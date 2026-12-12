
import React, { useState, useRef, useEffect } from 'react';
import { Contact, UserProfile, VibeCategory, VibeAction, VibePattern, VibeSignal, ChatMessage } from '../types';
import { ChevronLeft, Heart, Plus, X, CircleDot, Activity, PenTool, Wind, Grid3X3, Play, Pause, Square, MessageCircle, LayoutGrid, Info, Check, AlertCircle, Save } from 'lucide-react';
import { triggerHaptic, generateId } from '../constants';
import ChatDrawer from './ChatScreen'; 
import TicTacToe from './TicTacToe';
import DraggableChatButton from './DraggableChatButton';

const BREATHE_CONFIG = {
  calm: { total: 8000, inhale: 4000, label: 'Calm', hint: '4s in · 4s out' },
  meditation: { total: 10000, inhale: 4000, label: 'Deep', hint: '4s in · 6s out' },
  sad: { total: 12000, inhale: 5000, label: 'Soothe', hint: '5s in · 7s out' },
} as const;

const PATTERN_EMOJIS = ['✨', '💗', '🌙', '🔥', '🌊', '🦋'];

interface Props {
  contact: Contact;
  user: UserProfile;
  isOnline: boolean;
  onBack: () => void;
  incomingVibe: VibeSignal | null;
  onSendVibe: (type: VibeCategory, action: VibeAction, payload: Partial<VibeSignal>) => Promise<void>;
  customPatterns: VibePattern[];
  onSavePattern: (pattern: VibePattern) => void;
  onDeletePattern: (id: string) => void;
  
  // Chat Props
  chatMessages: ChatMessage[];
  isChatOpen: boolean;
  unreadCount: number;
  onToggleChat: (open: boolean) => void;
  onSendMessage: (text: string) => void;
  onClearChat: () => void;
}

const VibingScreen: React.FC<Props> = ({ 
  contact, user, isOnline, onBack, incomingVibe, onSendVibe, customPatterns, onSavePattern, onDeletePattern,
  chatMessages, isChatOpen, unreadCount, onToggleChat, onSendMessage, onClearChat
}) => {
  const [mode, setMode] = useState<'default' | 'heartbeat' | 'draw' | 'breathe' | 'matrix' | 'game-ttt'>('default');
  const [isPressing, setIsPressing] = useState(false);
  const [tapCount, setTapCount] = useState(0);
  const [status, setStatus] = useState<'idle' | 'holding' | 'tapped' | 'recording' | 'sending'>('idle');
  
  // Recorder & Whisper State
  const [showRecorder, setShowRecorder] = useState(false);
  const [recorderWhisper, setRecorderWhisper] = useState('');
  const [activeWhisper, setActiveWhisper] = useState<string | null>(null);
  
  // Info Modal
  const [showInfo, setShowInfo] = useState(false);
  
  // Heartbeat State
  const [isHeartbeatActive, setIsHeartbeatActive] = useState(false); // I am sending
  const [isPartnerPulse, setIsPartnerPulse] = useState(false); // They are sending
  const partnerPulseTimer = useRef<number | null>(null);
  const heartbeatCountRef = useRef(0);
  
  // Drawing State
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drawBufferRef = useRef<{x: number, y: number}[]>([]);
  const lastDrawPointRef = useRef<{x: number, y: number} | null>(null);
  const isDrawingRef = useRef(false);
  const [drawColor, setDrawColor] = useState('#e879f9'); 
  const lastSentTime = useRef(0);
  const partnerLastPointRef = useRef<{x: number, y: number} | null>(null);
  
  // Breathing State
  const [breatheVariant, setBreatheVariant] = useState<'calm' | 'meditation' | 'sad'>('calm');
  const [breathePhase, setBreathePhase] = useState<'in' | 'out'>('in');
  const [isBreatheActive, setIsBreatheActive] = useState(false);
  
  // Matrix Game State
  const [matrixState, setMatrixState] = useState<'briefing' | 'playing' | 'waiting' | 'result'>('briefing');
  const [matrixDifficulty, setMatrixDifficulty] = useState<'easy' | 'medium' | 'hard'>('easy');
  const [myMatrixSelection, setMyMatrixSelection] = useState<number | null>(null);
  const [matrixScore, setMatrixScore] = useState({ matches: 0, rounds: 0 });
  const [tttSignal, setTttSignal] = useState<VibeSignal | null>(null);
  const processedIdsRef = useRef<Set<string>>(new Set());
  const modeRef = useRef<string>('default');
  const [partnerMatrixSelection, setPartnerMatrixSelection] = useState<number | null>(null);
  
  // Recorder State
  const [recordingData, setRecordingData] = useState<number[]>([]);
  const drumStartTime = useRef<number>(0);
  const lastDrumEndTime = useRef<number>(0);
  const pressStartTime = useRef<number | null>(null);
  const tapTimer = useRef<number | null>(null);
  const tapCountRef = useRef(0);

  useEffect(() => { modeRef.current = mode; }, [mode]);

  const MATRIX_SIZES = { easy: 4, medium: 9, hard: 16 } as const;

  const drawSegment = (from: {x: number, y: number} | null, to: {x: number, y: number}, color: string) => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const w = canvas.width, h = canvas.height;
    ctx.strokeStyle = color; ctx.fillStyle = color; ctx.lineWidth = 8; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.shadowColor = color; ctx.shadowBlur = 12;
    if (from) {
      ctx.beginPath(); ctx.moveTo(from.x * w, from.y * h); ctx.lineTo(to.x * w, to.y * h); ctx.stroke();
    } else {
      ctx.beginPath(); ctx.arc(to.x * w, to.y * h, 4, 0, Math.PI * 2); ctx.fill();
    }
  };

  // --- INCOMING SIGNAL HANDLER ---
  // Each signal is handled exactly once (by id), so closing a mode never re-opens it from a stale invite.
  useEffect(() => {
    if (!incomingVibe) return;
    if (processedIdsRef.current.has(incomingVibe.id)) return;
    processedIdsRef.current.add(incomingVibe.id);
    const currentMode = modeRef.current;
    // An invite pulls you into a mode only when you are on the main touch screen (never out of another game).
    const openIfIdle = (target: typeof mode) => {
        if (currentMode === target) return true;
        if (currentMode === 'default') { setMode(target); return true; }
        return false;
    };

    if (incomingVibe.category === 'touch' && incomingVibe.action === 'data') {
        const text = incomingVibe.whisperText || (incomingVibe.touchType === 'pattern' ? incomingVibe.patternEmoji : null);
        if (text) {
            setActiveWhisper(text);
            window.setTimeout(() => setActiveWhisper(null), 4000);
        }
    } else if (incomingVibe.category === 'breathe') {
        if (incomingVibe.action === 'invite') { openIfIdle('breathe'); }
        else if (incomingVibe.action === 'sync') {
            if (openIfIdle('breathe')) {
                if (incomingVibe.variant) setBreatheVariant(incomingVibe.variant);
                setIsBreatheActive(true);
            }
        } else if (incomingVibe.action === 'stop' && currentMode === 'breathe') setIsBreatheActive(false);
    } else if (incomingVibe.category === 'draw') {
        if (incomingVibe.action === 'invite') { openIfIdle('draw'); }
        else if (incomingVibe.action === 'stop') {
            const c = canvasRef.current; c?.getContext('2d')?.clearRect(0, 0, c.width, c.height);
        } else if (incomingVibe.action === 'data' && incomingVibe.points?.length && openIfIdle('draw')) {
            // Canvas may mount on this render; draw on next frame.
            const pts = incomingVibe.points; const color = incomingVibe.color || '#e879f9';
            requestAnimationFrame(() => {
                let prev: {x: number, y: number} | null = pts.length > 1 ? null : partnerLastPointRef.current;
                pts.forEach(p => { drawSegment(prev, p, color); prev = p; });
                partnerLastPointRef.current = pts[pts.length - 1];
            });
        }
    } else if (incomingVibe.category === 'heartbeat') {
        if (incomingVibe.action === 'invite') { openIfIdle('heartbeat'); }
        else if (incomingVibe.action === 'data') {
            setIsPartnerPulse(true);
            if (partnerPulseTimer.current) window.clearTimeout(partnerPulseTimer.current);
            partnerPulseTimer.current = window.setTimeout(() => setIsPartnerPulse(false), 2500);
        } else if (incomingVibe.action === 'stop') setIsPartnerPulse(false);
    } else if (incomingVibe.category === 'matrix') {
        if (incomingVibe.action === 'invite') {
            if (openIfIdle('matrix') && incomingVibe.difficulty) {
                setMatrixDifficulty(incomingVibe.difficulty);
                setMatrixState('playing'); setMyMatrixSelection(null); setPartnerMatrixSelection(null);
            }
        } else if (incomingVibe.action === 'select' && typeof incomingVibe.selectionIndex === 'number') {
            if (currentMode === 'matrix') setPartnerMatrixSelection(incomingVibe.selectionIndex);
        } else if (incomingVibe.action === 'reset' && currentMode === 'matrix') {
            setMatrixState('briefing'); setMyMatrixSelection(null); setPartnerMatrixSelection(null);
        }
    } else if (incomingVibe.category === 'game-ttt') {
        if (openIfIdle('game-ttt')) setTttSignal(incomingVibe);
    }
  }, [incomingVibe]);

  // Telepathy: reveal once both have chosen
  useEffect(() => {
    if (myMatrixSelection !== null && partnerMatrixSelection !== null && matrixState !== 'result') {
        setMatrixState('result');
        const matched = myMatrixSelection === partnerMatrixSelection;
        setMatrixScore(s => ({ matches: s.matches + (matched ? 1 : 0), rounds: s.rounds + 1 }));
    }
  }, [myMatrixSelection, partnerMatrixSelection, matrixState]);

  useEffect(() => () => { if (partnerPulseTimer.current) window.clearTimeout(partnerPulseTimer.current); }, []);

  // --- LOOPS (Heartbeat, Breathe, Draw) ---
  useEffect(() => {
    let interval: number;
    if (mode === 'heartbeat' && isHeartbeatActive) {
        heartbeatCountRef.current = 0;
        const beat = () => {
            heartbeatCountRef.current += 1;
            if (heartbeatCountRef.current > 10) {
                // AUTO-STOP after 10 beats (Organic end)
                setIsHeartbeatActive(false); 
                onSendVibe('heartbeat', 'stop', {}); 
                window.clearInterval(interval); 
                return;
            }
            onSendVibe('heartbeat', 'data', { count: heartbeatCountRef.current });
            triggerHaptic([50, 100, 50]);
        };
        beat(); interval = window.setInterval(beat, 1000);
    }
    return () => window.clearInterval(interval);
  }, [mode, isHeartbeatActive]);

  useEffect(() => {
      let interval: number; let vibrationTimeout: number;
      if (mode === 'breathe' && isBreatheActive) {
          const currentConfig = BREATHE_CONFIG[breatheVariant];
          const runCycle = () => {
             setBreathePhase('in'); triggerHaptic([currentConfig.inhale]); 
             vibrationTimeout = window.setTimeout(() => { setBreathePhase('out'); }, currentConfig.inhale);
          };
          runCycle(); interval = window.setInterval(runCycle, currentConfig.total);
      }
      return () => { window.clearInterval(interval); window.clearTimeout(vibrationTimeout); setBreathePhase('out'); };
  }, [mode, breatheVariant, isBreatheActive]);

  useEffect(() => {
      let interval: number;
      if (mode === 'draw') {
          const resize = () => { if (canvasRef.current) { canvasRef.current.width = window.innerWidth; canvasRef.current.height = window.innerHeight; } };
          resize(); window.addEventListener('resize', resize);
          partnerLastPointRef.current = null;
          interval = window.setInterval(() => {
              if (canvasRef.current) {
                  const ctx = canvasRef.current.getContext('2d');
                  if (ctx) { ctx.save(); ctx.shadowBlur = 0; ctx.fillStyle = 'rgba(0, 0, 0, 0.04)'; ctx.fillRect(0, 0, canvasRef.current.width, canvasRef.current.height); ctx.restore(); }
              }
          }, 100);
          return () => { window.clearInterval(interval); window.removeEventListener('resize', resize); };
      }
      return () => window.clearInterval(interval);
  }, [mode]);

  // --- ACTIONS ---
  const triggerPulse = () => {
      // One-way trigger, no stopping manually necessary
      if (!isHeartbeatActive) {
          setIsHeartbeatActive(true);
      }
  };

  const toggleBreathe = () => {
    // Independent control - toggle local state and send signal, but don't lock UI
    if (isBreatheActive) { 
        onSendVibe('breathe', 'stop', {}); 
        setIsBreatheActive(false); 
    } else { 
 onSendVibe('breathe', 'sync', { variant: breatheVariant }); 
        setIsBreatheActive(true); 
    }
  };
  const handleStart = (e: React.PointerEvent) => {
    if (status === 'recording' || status === 'sending') return;
    const target = e.target as HTMLElement; if (target.closest('button')) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    setIsPressing(true); setStatus('holding'); pressStartTime.current = Date.now();
    if (tapTimer.current) { window.clearTimeout(tapTimer.current); tapTimer.current = null; }
    triggerHaptic(60);
  };
  const handleEnd = () => {
    if (status === 'recording' || status === 'sending') return;
    if (!isPressing || !pressStartTime.current) return;
    const duration = Date.now() - pressStartTime.current; setIsPressing(false); pressStartTime.current = null;
    if (duration > 500) {
      setStatus('sending'); onSendVibe('touch', 'data', { touchType: 'hold', duration: Math.min(duration, 5000) }).finally(() => setStatus('idle')); triggerHaptic([100, 200, 100]);
    } else {
      tapCountRef.current += 1; setTapCount(tapCountRef.current); setStatus('tapped'); triggerHaptic(80);
      tapTimer.current = window.setTimeout(() => {
        const finalCount = tapCountRef.current; setStatus('sending');
        onSendVibe('touch', 'data', { touchType: 'tap', count: finalCount }).finally(() => { setStatus('idle'); setTapCount(0); tapCountRef.current = 0; });
      }, 600);
    }
  };
  const flushDraw = (force = false) => {
    const now = Date.now();
    if (drawBufferRef.current.length === 0) return;
    if (!force && now - lastSentTime.current < 80) return;
    onSendVibe('draw', 'data', { points: drawBufferRef.current, color: drawColor });
    // Keep the last point so the next chunk connects to this one on their screen.
    drawBufferRef.current = [drawBufferRef.current[drawBufferRef.current.length - 1]];
    lastSentTime.current = now;
  };
  const toNormalized = (e: React.PointerEvent) => ({ x: e.clientX / window.innerWidth, y: e.clientY / window.innerHeight });
  const handleDrawDown = (e: React.PointerEvent) => {
    e.stopPropagation(); (e.target as Element).setPointerCapture?.(e.pointerId);
    isDrawingRef.current = true;
    const p = toNormalized(e);
    drawSegment(null, p, drawColor);
    lastDrawPointRef.current = p;
    drawBufferRef.current = [p];
  };
  const handleDrawMove = (e: React.PointerEvent) => {
    if (!isDrawingRef.current) return;
    e.stopPropagation();
    const p = toNormalized(e);
    drawSegment(lastDrawPointRef.current, p, drawColor);
    lastDrawPointRef.current = p;
    drawBufferRef.current.push(p);
    flushDraw();
  };
  const handleDrawUp = () => {
    if (!isDrawingRef.current) return;
    isDrawingRef.current = false;
    if (drawBufferRef.current.length > 1) flushDraw(true);
    else if (drawBufferRef.current.length === 1) { onSendVibe('draw', 'data', { points: [drawBufferRef.current[0]], color: drawColor }); }
    drawBufferRef.current = [];
    lastDrawPointRef.current = null;
  };
  const clearDrawing = () => {
    const c = canvasRef.current; c?.getContext('2d')?.clearRect(0, 0, c.width, c.height);
    onSendVibe('draw', 'stop', {});
  };
  const handleMatrixTileClick = (index: number) => {
      if (matrixState !== 'playing') return;
      setMyMatrixSelection(index); triggerHaptic(50); onSendVibe('matrix', 'select', { selectionIndex: index });
      setMatrixState('waiting');
  };
  useEffect(() => {
    if (matrixState === 'result' && myMatrixSelection !== null && partnerMatrixSelection !== null) {
        if (myMatrixSelection === partnerMatrixSelection) triggerHaptic([300, 100, 300, 100, 600]); else triggerHaptic([50]); 
    }
  }, [matrixState]);
  const startMatrixGame = () => {
      setMatrixState('playing'); setMyMatrixSelection(null); setPartnerMatrixSelection(null);
      onSendVibe('matrix', 'invite', { difficulty: matrixDifficulty });
  };
  const handleDrumStart = (e: React.PointerEvent) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const now = Date.now();
    // Record the real pause since the previous tap (capped), so the rhythm is kept.
    if (lastDrumEndTime.current && recordingData.length > 0) {
      const gap = Math.min(Math.max(now - lastDrumEndTime.current, 60), 1500);
      setRecordingData(prev => [...prev, gap]);
    }
    drumStartTime.current = now; triggerHaptic(30);
  };
  const handleDrumEnd = () => {
    if (drumStartTime.current === 0) return; const duration = Date.now() - drumStartTime.current; drumStartTime.current = 0;
    lastDrumEndTime.current = Date.now();
    const vibe = duration > 250 ? Math.min(duration, 3000) : 100; triggerHaptic(vibe);
    setRecordingData(prev => (prev.length >= 59 ? prev : [...prev, vibe]));
  };
  
  const saveRecording = () => {
      if (recordingData.length > 0) { 
          onSavePattern({ 
              id: generateId(), 
              name: recorderWhisper.trim() || 'Pattern', 
              emoji: PATTERN_EMOJIS[customPatterns.length % PATTERN_EMOJIS.length], 
              data: recordingData,
              defaultMessage: recorderWhisper
          }); 
          
          // If we have a whisper, we can immediately send it as a test or just save the pattern
          // The prompt implies "send a whisper" so let's send it now? 
          // Actually, slots are usually for saving. Let's send it immediately as well if they wish, 
          // OR the pattern button will now carry this whisper.
          // For now, we save it. The button render below handles sending the message.
      }
      setRecordingData([]); lastDrumEndTime.current = 0;
      setRecorderWhisper('');
      setShowRecorder(false); 
      setStatus('idle');
  };

  const renderPatternSlot = (index: number) => {
    const pattern = customPatterns[index];
    if (!pattern) return ( <button key={`slot-${index}`} onClick={() => { setShowRecorder(true); setStatus('recording'); }} className={`w-14 h-14 rounded-full border border-dashed border-white/20 hover:border-pink-300 flex items-center justify-center text-white/40 hover:text-pink-300 transition-all ${status === 'sending' || status === 'recording' ? 'opacity-0 pointer-events-none' : 'opacity-100'}`}><Plus size={18} /></button> );
    return (
      <div key={pattern.id} className={`relative group w-16 h-16 ${status === 'sending' || status === 'recording' ? 'opacity-0 pointer-events-none' : 'opacity-100'}`}>
        <button onClick={() => { setStatus('sending'); triggerHaptic(pattern.data); onSendVibe('touch', 'data', { touchType: 'pattern', patternData: pattern.data, patternEmoji: pattern.emoji, patternName: pattern.name, whisperText: pattern.defaultMessage }).finally(() => setStatus('idle')); }} className={`glass-button w-full h-full rounded-3xl flex flex-col items-center justify-center gap-1 active:scale-90 overflow-hidden relative shadow-lg bg-white/5`}><span className="text-xl filter drop-shadow-md">{pattern.emoji}</span></button>
        <button onClick={(e) => { e.stopPropagation(); if(confirm('Delete pattern?')) onDeletePattern(pattern.id); }} className="absolute -top-1 -right-1 w-5 h-5 bg-black rounded-full border border-white/20 flex items-center justify-center text-white/50 hover:text-red-400 z-10 opacity-70 md:opacity-0 md:group-hover:opacity-100 transition-opacity"><X size={10} /></button>
      </div>
    );
  };
  const handleModeSwitch = (newMode: 'heartbeat' | 'draw' | 'breathe' | 'matrix' | 'game-ttt') => {
      setMode(newMode);
      if (newMode === 'matrix') { setMatrixState('briefing'); setMyMatrixSelection(null); setPartnerMatrixSelection(null); }
      if (newMode === 'game-ttt') setTttSignal(null);
      if (newMode === 'heartbeat') onSendVibe('heartbeat', 'invite', {});
      else if (newMode === 'draw') onSendVibe('draw', 'invite', {});
      else if (newMode === 'breathe') onSendVibe('breathe', 'invite', {});
      else if (newMode === 'matrix') onSendVibe('matrix', 'invite', {});
      else if (newMode === 'game-ttt') onSendVibe('game-ttt', 'invite', {});
  };

  const closeRecorder = () => {
    setShowRecorder(false);
    setRecorderWhisper('');
    setRecordingData([]); lastDrumEndTime.current = 0;
    setStatus('idle');
  };

  let content;
  if (mode === 'heartbeat') {
      content = (
          <div className="flex-1 flex flex-col items-center justify-center animate-in zoom-in duration-500 relative">
              <button onClick={() => { setIsHeartbeatActive(false); onSendVibe('heartbeat', 'stop', {}); setMode('default'); }} className="absolute top-4 right-4 p-3 glass-button rounded-full text-white/60 hover:text-white transition-colors"><X size={24} /></button>
              
              <p className="text-rose-200/60 uppercase tracking-[0.2em] text-xs font-bold mb-12 animate-pulse">
                {isPartnerPulse ? `Feeling ${contact.name}'s heart` : isHeartbeatActive ? 'Sending your heartbeat...' : 'Shared Pulse'}
              </p>

              <button 
                onClick={triggerPulse}
                disabled={isHeartbeatActive}
                className={`relative group transition-all duration-700 rounded-full flex items-center justify-center
                    ${isHeartbeatActive ? 'scale-110 cursor-default' : 'active:scale-95 cursor-pointer hover:bg-rose-500/10'}
                `}
              >
                  <div className={`w-40 h-40 rounded-full border border-rose-500/30 flex items-center justify-center relative ${isHeartbeatActive || isPartnerPulse ? 'animate-heartbeat-double bg-rose-500/20 shadow-[0_0_60px_rgba(244,63,94,0.3)]' : 'bg-transparent'}`}>
                        <Heart 
                            size={64} 
                            strokeWidth={1}
                            className={`transition-all duration-700 ${isHeartbeatActive || isPartnerPulse ? 'fill-rose-500 text-rose-500' : 'text-rose-300/50 fill-transparent'}`} 
                        />
                        {/* Ripples */}
                        {(isHeartbeatActive || isPartnerPulse) && (
                            <>
                                <div className="absolute inset-0 rounded-full border border-rose-500/40 animate-ping opacity-20" style={{ animationDuration: '1s' }} />
                                <div className="absolute -inset-4 rounded-full border border-rose-500/20 animate-ping opacity-10" style={{ animationDuration: '1.5s' }} />
                            </>
                        )}
                  </div>
                  {!isHeartbeatActive && <span className="absolute mt-56 text-white/40 text-xs font-medium tracking-widest">SEND YOUR HEART</span>}
              </button>
          </div>
      )
  } else if (mode === 'draw') {
      content = (
          <div className="fixed inset-0 z-50 bg-black animate-in fade-in duration-500">
              <canvas ref={canvasRef} className="touch-none block w-full h-full" onPointerDown={handleDrawDown} onPointerMove={handleDrawMove} onPointerUp={handleDrawUp} onPointerCancel={handleDrawUp} onPointerLeave={handleDrawUp} />
               <div className="absolute top-8 left-0 right-0 flex flex-col items-center pointer-events-none"><p className="text-fuchsia-200/60 uppercase tracking-widest text-xs font-bold bg-fuchsia-500/10 px-4 py-1 rounded-full backdrop-blur border border-fuchsia-500/20">Draw together · {contact.name} sees it live</p></div>
               <div className="absolute bottom-24 left-0 right-0 flex items-center justify-center gap-4">{['#e879f9', '#22d3ee', '#f472b6', '#a78bfa'].map(c => (<button key={c} onClick={() => setDrawColor(c)} className={`w-10 h-10 rounded-full border-2 transition-transform active:scale-90 ${drawColor === c ? 'border-white scale-125 shadow-lg shadow-fuchsia-500/30' : 'border-transparent'}`} style={{ backgroundColor: c }} />))}</div>
               <div className="absolute bottom-8 left-0 right-0 flex items-center justify-center gap-3">
                   <button onClick={clearDrawing} className="glass-button px-6 py-3 rounded-full text-sm font-bold text-white/80 hover:bg-fuchsia-500/20">Clear</button>
                   <button onClick={() => setMode('default')} className="glass-button px-8 py-3 rounded-full text-sm font-bold flex items-center gap-2 text-white hover:bg-fuchsia-500/20"><X size={16} /> Close</button>
               </div>
          </div>
      )
  } else if (mode === 'breathe') {
      content = (
          <div className="flex-1 flex flex-col items-center justify-center animate-in fade-in duration-1000 relative">
               <button onClick={() => { setMode('default'); setIsBreatheActive(false); onSendVibe('breathe', 'stop', {}); }} className="absolute top-4 right-4 p-3 glass-button rounded-full text-white/60 hover:text-white"><X size={24} /></button>
               <p className="text-sky-200/60 uppercase tracking-widest text-xs font-bold mb-4">{isBreatheActive ? (breathePhase === 'in' ? 'Breathe in' : 'Breathe out') : 'Sync your breathing'}</p>
               {!isBreatheActive && (
                 <div className="flex gap-2 mb-10">
                   {(Object.keys(BREATHE_CONFIG) as Array<keyof typeof BREATHE_CONFIG>).map(v => (
                     <button key={v} onClick={() => setBreatheVariant(v)} className={`px-4 py-2 rounded-full text-xs font-bold border transition-all ${breatheVariant === v ? 'bg-sky-400/20 border-sky-300/50 text-sky-100' : 'border-white/10 text-white/50'}`}>
                       {BREATHE_CONFIG[v].label}
                     </button>
                   ))}
                 </div>
               )}
               {isBreatheActive && <p className="text-white/30 text-[10px] uppercase tracking-widest mb-10">{BREATHE_CONFIG[breatheVariant].hint}</p>}
               <div className="relative flex items-center justify-center mb-16">
                   <div className={`w-24 h-24 bg-sky-400/30 rounded-full absolute transition-all ease-in-out`} style={{ transform: (breathePhase === 'in' && isBreatheActive) ? 'scale(3)' : 'scale(1)', opacity: (breathePhase === 'in' && isBreatheActive) ? 0.4 : 0.1, transitionDuration: `${breathePhase === 'in' ? BREATHE_CONFIG[breatheVariant].inhale : BREATHE_CONFIG[breatheVariant].total - BREATHE_CONFIG[breatheVariant].inhale}ms` }} />
                   <div className={`w-48 h-48 border-2 ${isBreatheActive ? 'border-sky-300/40 shadow-[0_0_60px_rgba(125,211,252,0.2)]' : 'border-white/10'} rounded-full flex items-center justify-center transition-all ease-in-out backdrop-blur-sm`} style={{ transform: (breathePhase === 'in' && isBreatheActive) ? 'scale(1.5)' : 'scale(1)', transitionDuration: `${breathePhase === 'in' ? BREATHE_CONFIG[breatheVariant].inhale : BREATHE_CONFIG[breatheVariant].total - BREATHE_CONFIG[breatheVariant].inhale}ms` }}><button onClick={toggleBreathe} className="p-4 rounded-full bg-white/5 hover:bg-white/20 transition-colors">{isBreatheActive ? <Square size={32} className="text-white fill-white" /> : <Play size={40} className="text-white fill-white ml-2" />}</button></div>
               </div>
          </div>
      )
  } else if (mode === 'matrix') {
      content = (
          <div className="flex-1 flex flex-col items-center justify-center animate-in slide-in-from-bottom duration-500 relative w-full h-full p-4">
               <button onClick={() => { setMode('default'); onSendVibe('matrix', 'reset', {}); }} className="absolute top-2 right-2 p-3 glass-button rounded-full text-white/60 hover:text-white z-30"><X size={24} /></button>
               {matrixState === 'briefing' ? (
                 <div className="text-center space-y-5 max-w-xs">
                   <h2 className="text-2xl font-outfit font-bold text-white">Telepathy</h2>
                   <p className="text-white/50 text-sm">You both secretly pick a tile. If you pick the same one, your phones celebrate together.</p>
                   <div className="flex gap-2 justify-center">
                     {(['easy', 'medium', 'hard'] as const).map(d => (
                       <button key={d} onClick={() => setMatrixDifficulty(d)} className={`px-4 py-2 rounded-full text-xs font-bold uppercase tracking-wider border ${matrixDifficulty === d ? 'bg-cyan-400/20 border-cyan-300/50 text-cyan-100' : 'border-white/10 text-white/50'}`}>{d}</button>
                     ))}
                   </div>
                   {matrixScore.rounds > 0 && <p className="text-white/40 text-xs">In sync {matrixScore.matches} of {matrixScore.rounds}</p>}
                   <button onClick={startMatrixGame} className="bg-cyan-100/90 text-cyan-900 py-3 px-8 rounded-full font-bold">Start</button>
                 </div>
               ) : ( 
                 <div className="flex flex-col items-center gap-6">
                    <p className="text-white/50 text-xs uppercase tracking-widest font-bold">
                      {matrixState === 'playing' ? 'Pick the tile they will pick' : matrixState === 'waiting' ? `Waiting for ${contact.name}...` : ''}
                      {matrixState === 'playing' && partnerMatrixSelection !== null && ' · they chose'}
                    </p>
                    <div className="grid gap-2 w-[80vw] max-w-sm aspect-square" style={{ gridTemplateColumns: `repeat(${Math.sqrt(MATRIX_SIZES[matrixDifficulty])}, 1fr)` }}>{Array.from({ length: MATRIX_SIZES[matrixDifficulty] }).map((_, i) => (<button key={i} onClick={() => handleMatrixTileClick(i)} className={`rounded-3xl border transition-all ${myMatrixSelection === i ? 'bg-cyan-500 border-cyan-300' : matrixState === 'result' && partnerMatrixSelection === i ? 'bg-rose-400/60 border-rose-300' : 'bg-white/5 border-white/10 active:scale-95'}`} />))}</div>
                    {matrixState === 'result' && (
                        <div className="absolute inset-0 flex items-center justify-center bg-black/50 backdrop-blur-sm z-20 animate-in fade-in duration-300">
                             <div className="text-center space-y-4 p-8 glass-panel rounded-[2rem]">
                                {myMatrixSelection === partnerMatrixSelection ? (
                                    <>
                                        <div className="w-20 h-20 bg-emerald-500/20 rounded-full flex items-center justify-center mx-auto mb-2"><Check size={40} className="text-emerald-400" /></div>
                                        <h3 className="text-3xl font-bold text-white">Connected</h3>
                                        <p className="text-white/60">Your minds are synced.</p>
                                    </>
                                ) : (
                                    <>
                                        <div className="w-20 h-20 bg-rose-500/20 rounded-full flex items-center justify-center mx-auto mb-2"><AlertCircle size={40} className="text-rose-400" /></div>
                                        <h3 className="text-3xl font-bold text-white">Drifted</h3>
                                        <p className="text-white/60">Try again to find alignment.</p>
                                    </>
                                )}
                                <p className="text-white/40 text-xs">In sync {matrixScore.matches} of {matrixScore.rounds}</p>
                                <button onClick={startMatrixGame} className="bg-white text-black px-8 py-3 rounded-full font-bold mt-4">Play Again</button>
                             </div>
                        </div>
                    )}
                 </div>
               )}
          </div>
      )
  } else if (mode === 'game-ttt') {
      content = (
          <TicTacToe 
              userCode={user.pairCode}
              contactCode={contact.pairCode}
              onSendSignal={onSendVibe}
              incomingVibe={tttSignal}
              onClose={() => { setTttSignal(null); setMode('default'); }}
          />
      )
  } else {
      content = (
          <div className="flex-1 flex flex-row items-center justify-between relative overflow-hidden">
              <div className="w-20 flex flex-col items-start justify-center gap-6 pl-3 z-20">{renderPatternSlot(0)}{renderPatternSlot(1)}{renderPatternSlot(2)}</div>
              <div className="flex-1 flex flex-col items-center justify-center relative h-full">
                  <div onPointerDown={handleStart} onPointerUp={handleEnd} onPointerLeave={handleEnd} onPointerCancel={handleEnd} onContextMenu={e => e.preventDefault()} className={`relative group cursor-pointer no-select touch-none transition-opacity z-10 flex flex-col items-center ${status === 'recording' ? 'pointer-events-none opacity-20 blur-sm' : ''} ${status === 'sending' ? 'opacity-50' : ''}`}>
                       <Heart 
                            size={160} 
                            strokeWidth={0.8} 
                            className={`
                                ${contact.color.replace('bg-', 'text-').replace('from-', 'text-')} 
                                ${isPressing 
                                    ? 'fill-white/20 scale-95 drop-shadow-[0_0_50px_rgba(244,63,94,0.5)]' 
                                    : 'fill-white/5 animate-pulse-slow'
                                } 
                                transition-all duration-300
                            `} 
                        />
                       {isPressing && (
                           <span className="absolute -bottom-12 text-white/50 text-xs font-medium tracking-widest uppercase animate-pulse">Holding you close...</span>
                       )}
                       {activeWhisper && (
                           <div className="absolute inset-0 flex items-center justify-center z-20 pointer-events-none">
                               <span className="text-white font-outfit text-xl font-bold drop-shadow-md text-center px-4 animate-in zoom-in fade-in slide-in-from-bottom-4 duration-500 bg-black/30 backdrop-blur-sm py-2 rounded-xl border border-white/10">
                                   {activeWhisper}
                               </span>
                           </div>
                       )}
                  </div>
              </div>
              <div className="w-20 flex flex-col items-end justify-center gap-6 pr-3 z-20">{renderPatternSlot(3)}{renderPatternSlot(4)}{renderPatternSlot(5)}</div>
              
              <div className="absolute bottom-4 inset-x-0 flex justify-center gap-4">
                  <button onClick={() => handleModeSwitch('heartbeat')} className="w-14 h-14 glass-button rounded-full flex items-center justify-center hover:bg-rose-500/20 text-white/80"><Activity size={22} /></button>
                  <button onClick={() => handleModeSwitch('draw')} className="w-14 h-14 glass-button rounded-full flex items-center justify-center hover:bg-fuchsia-500/20 text-white/80"><PenTool size={22} /></button>
                  <button onClick={() => handleModeSwitch('game-ttt')} className="w-14 h-14 glass-button rounded-full flex items-center justify-center hover:bg-cyan-500/20 text-white/80"><LayoutGrid size={22} /></button>
                  <button onClick={() => handleModeSwitch('matrix')} className="w-14 h-14 glass-button rounded-full flex items-center justify-center hover:bg-emerald-500/20 text-white/80"><Grid3X3 size={22} /></button>
                  <button onClick={() => handleModeSwitch('breathe')} className="w-14 h-14 glass-button rounded-full flex items-center justify-center hover:bg-sky-500/20 text-white/80"><Wind size={22} /></button>
              </div>
              
              {showRecorder && (
                  <div className="fixed inset-0 z-[120] bg-black/80 backdrop-blur-2xl flex flex-col p-8 items-center justify-center animate-in fade-in duration-300">
                       <h3 className="text-white/80 font-outfit text-xl mb-8 font-semibold">Record a Secret Whisper</h3>
                       
                       <div onPointerDown={handleDrumStart} onPointerUp={handleDrumEnd} onPointerLeave={handleDrumEnd} onPointerCancel={handleDrumEnd} onContextMenu={e => e.preventDefault()} style={{ touchAction: 'none' }} className="w-52 h-52 rounded-[4rem] glass-button flex items-center justify-center active:scale-95 transition-transform mb-8 shadow-2xl border-pink-500/30 bg-pink-500/10 cursor-pointer">
                            <div className="flex flex-col items-center gap-2">
                                <CircleDot size={60} className="text-pink-300" />
                                <span className="text-[10px] uppercase tracking-widest text-pink-200/50">{recordingData.length > 0 ? `${Math.ceil(recordingData.length / 2)} beats recorded` : 'Tap Rhythm'}</span>
                            </div>
                       </div>
                       
                       <input 
                            type="text" 
                            placeholder="Whisper..." 
                            value={recorderWhisper}
                            onChange={(e) => setRecorderWhisper(e.target.value)}
                            maxLength={20}
                            className="bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-center text-white placeholder-white/20 focus:outline-none focus:border-pink-500/50 w-full max-w-xs mb-8"
                       />
                       
                       <div className="flex gap-4">
                           {recordingData.length > 0 && <button onClick={() => triggerHaptic(recordingData)} className="px-5 py-4 bg-white/5 rounded-2xl text-white/60 hover:text-white font-bold"><Play size={18} /></button>}
                           <button onClick={closeRecorder} className="px-8 py-4 bg-white/5 rounded-2xl text-white/60 hover:text-white font-bold">Cancel</button>
                           <button onClick={saveRecording} disabled={recordingData.length === 0} className="px-8 py-4 bg-gradient-to-r from-pink-600 to-rose-600 rounded-2xl text-white font-bold shadow-lg shadow-pink-900/40 disabled:opacity-50 flex items-center gap-2">
                               <Save size={18} /> Save Whisper
                           </button>
                       </div>
                  </div>
              )}
          </div>
      );
  }

  return (
      <div className="flex-1 flex flex-col h-full w-full relative">
          {/* Header gap: keeps mode controls clear of the back / info buttons */}
          <div className="w-full h-24 shrink-0" />
          
          {/* Nav & Chat Button Overlay */}
          <div className="absolute top-0 left-0 right-0 z-50 pointer-events-none p-4 flex justify-between items-start mt-4">
              <button onClick={onBack} className="p-4 glass-button rounded-full text-white/60 hover:text-white pointer-events-auto shadow-xl backdrop-blur-xl">
                  <ChevronLeft size={24} />
              </button>
              
              <div className="mt-2 flex items-center gap-2 px-4 py-2 rounded-full bg-black/30 backdrop-blur border border-white/10 pointer-events-auto">
                  <div className={`w-2 h-2 rounded-full ${isOnline ? 'bg-emerald-400 shadow-[0_0_6px_#34d399]' : 'bg-white/30'}`} />
                  <span className="text-white/80 text-sm font-semibold">{contact.name}</span>
              </div>

              <button onClick={() => setShowInfo(true)} className="p-4 glass-button rounded-full text-white/60 hover:text-white pointer-events-auto shadow-xl backdrop-blur-xl">
                  <Info size={24} />
              </button>
          </div>

          <DraggableChatButton 
            onClick={() => onToggleChat(!isChatOpen)}
            unreadCount={unreadCount}
            isOpen={isChatOpen}
          />

          {/* Main Vibe Content */}
          <div className="flex-1 relative flex flex-col">
            {content}
          </div>
          
          <div className="w-full h-8 shrink-0" />

          {/* Chat Drawer Overlay */}
          <ChatDrawer 
              contact={contact} 
              user={user} 
              isOpen={isChatOpen} 
              onClose={() => onToggleChat(false)}
              messages={chatMessages}
              onSendMessage={onSendMessage}
              onClear={onClearChat}
          />
          
          {/* Info Modal */}
          {showInfo && (
              <div className="fixed inset-0 z-[130] bg-black/80 backdrop-blur-xl flex items-center justify-center p-8 animate-in fade-in duration-300" onClick={() => setShowInfo(false)}>
                  <div className="bg-zinc-900 border border-white/10 p-8 rounded-[2rem] max-w-sm space-y-4 shadow-2xl" onClick={e => e.stopPropagation()}>
                      <h3 className="text-xl font-outfit font-bold text-white">How to Vibe</h3>
                      <ul className="space-y-3 text-sm text-zinc-400">
                          <li className="flex gap-3"><Heart size={16} className="shrink-0 mt-0.5 text-rose-400" /> Tap the heart to send a touch. Hold to send warmth.</li>
                          <li className="flex gap-3"><Plus size={16} className="shrink-0 mt-0.5 text-pink-400" /> Use the side slots to record custom rhythms and whispers.</li>
                          <li className="flex gap-3"><Wind size={16} className="shrink-0 mt-0.5 text-sky-400" /> Breathe mode syncs your breath.</li>
                          <li className="flex gap-3"><Grid3X3 size={16} className="shrink-0 mt-0.5 text-emerald-400" /> Telepathy checks if you're thinking alike.</li>
                      </ul>
                      <button onClick={() => setShowInfo(false)} className="w-full py-4 bg-white/10 hover:bg-white/20 rounded-xl text-white font-bold mt-4">Got it</button>
                  </div>
              </div>
          )}
      </div>
  );
};

export default VibingScreen;
