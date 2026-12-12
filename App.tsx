import React, { useState, useEffect, useRef } from 'react';
import { AppScreen, UserProfile, Contact, VibeSignal, VibePattern, VibeCategory, VibeAction, ChatMessage } from './types';
import SetupScreen from './components/SetupScreen';
import Dashboard from './components/Dashboard';
import PairingScreen from './components/PairingScreen';
import VibingScreen from './components/VibingScreen';
import { triggerHaptic, generateId, encryptMessage, decryptMessage, getChannelName } from './constants';
import * as Ably from 'ably';
import { requestForToken } from './src/firebase';

type ConnectionStatus = 'connecting' | 'connected' | 'error';

// --- ABLY AUTH ---
// Production: the browser asks our own serverless endpoint (/api/ably-token) for a short-lived
// token, so the Ably API key never ships to the browser.
// Local development: set VITE_ABLY_KEY in .env.local to connect directly with a key.
const buildAblyOptions = (clientId: string): Ably.ClientOptions => {
  const devKey = import.meta.env.VITE_ABLY_KEY as string | undefined;
  if (devKey) return { key: devKey, clientId, autoConnect: true };
  const authUrl = (import.meta.env.VITE_ABLY_AUTH_URL as string | undefined) || '/api/ably-token';
  return { authUrl, authParams: { clientId }, clientId, autoConnect: true };
};

const loadJSON = <T,>(key: string, fallback: T): T => {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
};

const App: React.FC = () => {
  const [screen, setScreen] = useState<AppScreen>(AppScreen.SETUP);
  const [user, setUser] = useState<UserProfile | null>(null);
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [activeContact, setActiveContact] = useState<Contact | null>(null);

  // Refs for Event Listener State Stability
  const contactsRef = useRef<Contact[]>([]);
  const userRef = useRef<UserProfile | null>(null);
  const activeContactRef = useRef<Contact | null>(null);

  // Signals (only signals from the contact currently on screen)
  const [incomingVibe, setIncomingVibe] = useState<VibeSignal | null>(null);

  // Chat State (Hoisted)
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [isChatOpen, setIsChatOpen] = useState(false);
  const [unreadChatCount, setUnreadChatCount] = useState(0);

  // Global States
  const [connectionStatus, setConnectionStatus] = useState<ConnectionStatus>('connecting');
  const [onlineContacts, setOnlineContacts] = useState<Set<string>>(new Set());
  const [customPatterns, setCustomPatterns] = useState<VibePattern[]>([]);
  const [visualShake, setVisualShake] = useState(false);

  const ablyRef = useRef<Ably.Realtime | null>(null);
  const myChannelRef = useRef<Ably.RealtimeChannel | null>(null);
  const wakeLockRef = useRef<any>(null);
  const isChatOpenRef = useRef(false);

  // Sync Refs
  useEffect(() => { contactsRef.current = contacts; }, [contacts]);
  useEffect(() => { userRef.current = user; }, [user]);
  useEffect(() => { activeContactRef.current = activeContact; }, [activeContact]);
  useEffect(() => { isChatOpenRef.current = isChatOpen; }, [isChatOpen]);

  // Chat Message Pruning (5m TTL)
  useEffect(() => {
    const interval = setInterval(() => {
      const fiveMinutesAgo = Date.now() - 5 * 60 * 1000;
      setChatMessages(prev => {
        const next = prev.filter(m => m.timestamp > fiveMinutesAgo);
        return next.length === prev.length ? prev : next;
      });
    }, 10000);
    return () => clearInterval(interval);
  }, []);

  // --- FCM TOKEN ---
  // Only fetch a push token once the user has granted notification permission
  // (asking for permission without a tap is blocked on iOS and penalised on Android).
  const refreshPushToken = async () => {
    if (!('Notification' in window) || Notification.permission !== 'granted') return;
    const token = await requestForToken();
    const currentUser = userRef.current;
    if (!token || !currentUser || currentUser.fcmToken === token) return;
    const updated = { ...currentUser, fcmToken: token };
    userRef.current = updated;
    setUser(updated);
    localStorage.setItem('vibe_user', JSON.stringify(updated));
    myChannelRef.current?.presence.update({ fcmToken: token }).catch(() => {});
  };

  // --- INITIALIZATION ---
  useEffect(() => {
    const savedUser = loadJSON<UserProfile | null>('vibe_user', null);
    const savedContacts = loadJSON<Contact[]>('vibe_contacts', []);
    const savedPatterns = loadJSON<VibePattern[]>('vibe_custom_patterns', []);

    contactsRef.current = savedContacts;
    setContacts(savedContacts);
    setCustomPatterns(savedPatterns);

    if (savedUser) {
      userRef.current = savedUser;
      setUser(savedUser);
      setScreen(AppScreen.DASHBOARD);
      initRealtime(savedUser.pairCode, savedUser.fcmToken);
      refreshPushToken().catch(err => console.warn('Token background fetch failed', err));
    }

    // --- WAKELOCK & VISIBILITY ---
    const requestWakeLock = async () => {
      if ('wakeLock' in navigator && document.visibilityState === 'visible') {
        try {
          wakeLockRef.current = await (navigator as any).wakeLock.request('screen');
        } catch { /* Silent fail */ }
      }
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        requestWakeLock();
        // Mobile browsers drop sockets in the background; reconnect when we come back.
        const state = ablyRef.current?.connection.state;
        if (state && state !== 'connected' && state !== 'connecting') ablyRef.current?.connect();
      }
    };

    // --- VISUAL HAPTIC LISTENER ---
    const handleVisualHaptic = () => {
      setVisualShake(true);
      setTimeout(() => setVisualShake(false), 200);
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('vibe-visual-haptic', handleVisualHaptic);
    requestWakeLock();

    return () => {
      ablyRef.current?.close();
      ablyRef.current = null;
      wakeLockRef.current?.release?.();
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('vibe-visual-haptic', handleVisualHaptic);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // --- PRESENCE OF CONTACTS (live, re-subscribed when contacts or connection change) ---
  const contactCodesKey = contacts.map(c => c.pairCode).join(',');
  useEffect(() => {
    const ably = ablyRef.current;
    if (!ably || connectionStatus !== 'connected') return;
    let cancelled = false;
    const cleanups: Array<() => void> = [];

    const watch = async (c: Contact) => {
      const channel = ably.channels.get(await getChannelName(c.pairCode));
      if (cancelled) return;
      const refresh = async () => {
        try {
          const members = await channel.presence.get();
          if (cancelled) return;
          const online = !!members && members.length > 0;
          setOnlineContacts(prev => {
            if (prev.has(c.pairCode) === online) return prev;
            const next = new Set(prev);
            if (online) next.add(c.pairCode); else next.delete(c.pairCode);
            return next;
          });
          const token = members?.find(m => m.data?.fcmToken)?.data?.fcmToken;
          if (token && token !== c.fcmToken) {
            setContacts(prev => {
              const next = prev.map(p => (p.id === c.id ? { ...p, fcmToken: token } : p));
              localStorage.setItem('vibe_contacts', JSON.stringify(next));
              return next;
            });
          }
        } catch { /* ignore */ }
      };
      const listener = () => { refresh(); };
      channel.presence.subscribe(listener).catch(() => {});
      cleanups.push(() => channel.presence.unsubscribe(listener));
      refresh();
    };

    contactsRef.current.forEach(c => { watch(c); });
    return () => { cancelled = true; cleanups.forEach(fn => fn()); };
  }, [contactCodesKey, connectionStatus]);

  // --- HELPERS ---
  const saveCustomPattern = (pattern: VibePattern) => {
    setCustomPatterns(prev => {
      const updated = [...prev, pattern];
      localStorage.setItem('vibe_custom_patterns', JSON.stringify(updated));
      return updated;
    });
  };

  const deleteCustomPattern = (id: string) => {
    setCustomPatterns(prev => {
      const updated = prev.filter(p => p.id !== id);
      localStorage.setItem('vibe_custom_patterns', JSON.stringify(updated));
      return updated;
    });
  };

  const persistContacts = (updated: Contact[]) => {
    contactsRef.current = updated;
    setContacts(updated);
    localStorage.setItem('vibe_contacts', JSON.stringify(updated));
  };

  const deleteContact = (id: string) => {
    const removed = contacts.find(c => c.id === id);
    persistContacts(contacts.filter(c => c.id !== id));
    if (removed) setChatMessages(prev => prev.filter(m => m.peerCode !== removed.pairCode));
  };

  const addContact = (c: Contact) => {
    if (!contacts.some(x => x.pairCode === c.pairCode)) persistContacts([...contacts, c]);
    setScreen(AppScreen.DASHBOARD);
  };

  const resetApp = () => {
    if (confirm('Permanently reset your identity?')) {
      ablyRef.current?.close();
      localStorage.clear();
      window.location.reload();
    }
  };

  const handleUpdateUser = (newProfile: UserProfile) => {
    userRef.current = newProfile;
    setUser(newProfile);
    localStorage.setItem('vibe_user', JSON.stringify(newProfile));
    initRealtime(newProfile.pairCode, newProfile.fcmToken);
  };

  // --- ABLY CONNECTION ---
  const initRealtime = async (myCode: string, myToken?: string) => {
    try {
      ablyRef.current?.close();
      setConnectionStatus('connecting');

      const ably = new Ably.Realtime(buildAblyOptions(myCode));
      ablyRef.current = ably;

      ably.connection.on(change => {
        if (ablyRef.current !== ably) return; // stale instance
        if (change.current === 'connected') setConnectionStatus('connected');
        else if (change.current === 'failed') setConnectionStatus('error');
        else if (change.current === 'disconnected' || change.current === 'suspended' || change.current === 'connecting') setConnectionStatus('connecting');
      });

      const myChannel = ably.channels.get(await getChannelName(myCode));
      myChannelRef.current = myChannel;

      await myChannel.subscribe('vibration', message => {
        receiveVibe(message.data as VibeSignal);
      });

      // Always announce presence so contacts can see we are online.
      await myChannel.presence.enter({ fcmToken: myToken || null });
    } catch (err) {
      console.error('Realtime init failed', err);
      if (ablyRef.current?.connection.state !== 'connected') setConnectionStatus('error');
    }
  };

  // --- SIGNAL HANDLING LOGIC ---
  const receiveVibe = async (vibe: VibeSignal) => {
    const currentUser = userRef.current;
    const currentContacts = contactsRef.current;

    if (!currentUser || !vibe || typeof vibe !== 'object') return;
    if (vibe.senderUniqueId && vibe.senderUniqueId === currentUser.id) return;
    if (vibe.senderId === currentUser.pairCode) return;

    const contact = currentContacts.find((c: Contact) => c.pairCode === vibe.senderId);
    if (!contact) return; // Only accept signals from people you have added

    const isActivePeer = activeContactRef.current?.pairCode === contact.pairCode;

    // --- CHAT ---
    if (vibe.category === 'chat') {
      if (vibe.action === 'text' && vibe.payload) {
        const decrypted = await decryptMessage(vibe.payload, currentUser.pairCode, contact.pairCode);
        addChatMessage(vibe.id, vibe.senderId, contact.pairCode, decrypted, 'user', vibe.timestamp);
        sendNotification(vibe, contact, 'New whisper');
      } else if (vibe.action === 'clear') {
        setChatMessages(prev => prev.filter(m => m.peerCode !== contact.pairCode));
      }
      return; // No vibration for chat
    }

    // --- INVITATIONS (CONVERT TO CHAT SYSTEM MESSAGE) ---
    if (vibe.action === 'invite') {
      let gameName: string = vibe.category;
      if (vibe.category === 'matrix') gameName = 'Telepathy';
      if (vibe.category === 'game-ttt') gameName = 'Tic Tac Toe';
      const verb = vibe.category === 'matrix' || vibe.category === 'game-ttt' ? 'play' : 'share';
      const inviteText = `${contact.name} wants to ${verb} ${gameName}`;
      addChatMessage(vibe.id, 'SYSTEM', contact.pairCode, inviteText, 'system', vibe.timestamp);
      sendNotification(vibe, contact, inviteText);
    }

    // --- WHISPERS (EMOTIONAL ECHOES) ---
    if ((vibe.category === 'touch' || vibe.category === 'heartbeat') && vibe.action === 'data') {
      const WHISPERS = [
        'thinking of you', 'felt that', 'here with you', '💛', 'warmth', 'received',
        'softly', 'close', 'listening', 'yours', 'gentle', 'with you'
      ];
      if (Math.random() > 0.85) {
        const text = WHISPERS[Math.floor(Math.random() * WHISPERS.length)];
        addChatMessage(generateId(), 'SYSTEM', contact.pairCode, text, 'whisper', Date.now());
      }
    }

    // --- HAPTICS (work regardless of which screen is open) ---
    if (vibe.category === 'heartbeat' && vibe.action === 'data' && vibe.count && vibe.count <= 10) {
      triggerHaptic([50, 100, 50]);
    }
    if (vibe.category === 'touch' && vibe.action === 'data') {
      if (vibe.touchType === 'tap') {
        const n = Math.min(Math.max(vibe.count || 1, 1), 20);
        const pattern: number[] = [];
        for (let i = 0; i < n; i++) pattern.push(100, 120);
        triggerHaptic(pattern.slice(0, -1));
      }
      if (vibe.touchType === 'hold') triggerHaptic(Math.min(vibe.duration || 500, 5000));
      if (vibe.touchType === 'pattern' && Array.isArray(vibe.patternData)) triggerHaptic(vibe.patternData.slice(0, 60));
      sendNotification(vibe, contact, vibe.whisperText || 'A soft touch from them...');
    }

    // --- ROUTE TO THE OPEN CONVERSATION ---
    if (isActivePeer) setIncomingVibe({ ...vibe });
  };

  const addChatMessage = (id: string, senderId: string, peerCode: string, text: string, type: ChatMessage['type'], timestamp: number) => {
    setChatMessages(prev => (prev.some(m => m.id === id) ? prev : [...prev, { id, senderId, peerCode, text, timestamp, type }]));
    if (!isChatOpenRef.current && type !== 'whisper' && senderId !== userRef.current?.pairCode) {
      setUnreadChatCount(prev => prev + 1);
    }
  };

  const handleToggleChat = (open: boolean) => {
    setIsChatOpen(open);
    if (open) setUnreadChatCount(0);
  };

  const sendNotification = (vibe: VibeSignal, contact: Contact, body: string) => {
    if (!document.hidden) return;
    if (!('Notification' in window) || Notification.permission !== 'granted' || !('serviceWorker' in navigator)) return;
    const vibrate = vibe.category === 'touch' && vibe.touchType === 'pattern' && vibe.patternData ? vibe.patternData : [200, 100, 200];
    navigator.serviceWorker.ready
      .then(reg => reg.showNotification(contact.name, { body, tag: `vibe-${contact.pairCode}`, vibrate, icon: './icons/icon-192.png', badge: './icons/icon-192.png' } as NotificationOptions))
      .catch(() => {});
  };

  const sendVibeToPartner = async (targetCode: string, vibe: VibeSignal) => {
    if (!ablyRef.current || !user) return;

    if (vibe.category === 'chat' && vibe.action === 'text' && vibe.payload) {
      vibe.payload = await encryptMessage(vibe.payload, user.pairCode, targetCode);
      if (!vibe.payload) return;
    }
    // Local Feedback
    if (vibe.category === 'touch' && vibe.action === 'data') triggerHaptic(50);

    const targetChannel = ablyRef.current.channels.get(await getChannelName(targetCode));
    try {
      await targetChannel.publish('vibration', vibe);
    } catch (err) {
      console.error('Publish failed', err);
    }
  };

  const createAndSend = async (type: VibeCategory, action: VibeAction, payload: Partial<VibeSignal>) => {
    if (!activeContact || !user) return;
    const signal = {
      ...payload,
      id: generateId(), senderId: user.pairCode, senderUniqueId: user.id, senderName: user.displayName,
      timestamp: Date.now(), category: type, action
    } as VibeSignal;
    await sendVibeToPartner(activeContact.pairCode, signal);
  };

  const handleSendMessage = (text: string) => {
    if (!user || !activeContact) return;
    createAndSend('chat', 'text', { payload: text });
    addChatMessage(generateId(), user.pairCode, activeContact.pairCode, text, 'user', Date.now());
  };

  const openContact = (c: Contact) => {
    setActiveContact(c);
    activeContactRef.current = c;
    setIncomingVibe(null);
    setScreen(AppScreen.VIBING);
  };

  return (
    <div className={`min-h-screen h-full w-full flex flex-col no-select relative overflow-hidden bg-zinc-950 ${visualShake ? 'animate-shake' : ''}`}>
      <div className="flex-1 flex flex-col relative z-10 overflow-hidden">
        {screen === AppScreen.SETUP && (
          <SetupScreen
            onComplete={p => {
              userRef.current = p;
              setUser(p);
              setScreen(AppScreen.DASHBOARD);
              localStorage.setItem('vibe_user', JSON.stringify(p));
              initRealtime(p.pairCode, undefined);
            }}
          />
        )}

        {screen === AppScreen.DASHBOARD && user && (
          <Dashboard
            user={user} contacts={contacts} status={connectionStatus} onlineContacts={onlineContacts}
            onAdd={() => setScreen(AppScreen.PAIRING)}
            onContactClick={openContact}
            onDeleteContact={deleteContact} onResetApp={resetApp} onUpdateUser={handleUpdateUser}
            onNotificationsEnabled={() => { refreshPushToken().catch(() => {}); }}
          />
        )}

        {screen === AppScreen.PAIRING && user && (
          <PairingScreen
            myCode={user.pairCode}
            existingCodes={contacts.map(c => c.pairCode)}
            onBack={() => setScreen(AppScreen.DASHBOARD)}
            onAdd={addContact}
          />
        )}

        {screen === AppScreen.VIBING && activeContact && user && (
          <VibingScreen
            key={activeContact.id}
            contact={activeContact}
            user={user}
            isOnline={onlineContacts.has(activeContact.pairCode)}
            onBack={() => { setActiveContact(null); activeContactRef.current = null; setIsChatOpen(false); setScreen(AppScreen.DASHBOARD); }}
            incomingVibe={incomingVibe}
            onSendVibe={createAndSend}
            customPatterns={customPatterns}
            onSavePattern={saveCustomPattern}
            onDeletePattern={deleteCustomPattern}
            chatMessages={chatMessages.filter(m => m.peerCode === activeContact.pairCode)}
            isChatOpen={isChatOpen}
            unreadCount={unreadChatCount}
            onToggleChat={handleToggleChat}
            onSendMessage={handleSendMessage}
            onClearChat={() => {
              setChatMessages(prev => prev.filter(m => m.peerCode !== activeContact.pairCode));
              createAndSend('chat', 'clear', {});
            }}
          />
        )}
      </div>
    </div>
  );
};

export default App;
