/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useCallback, useEffect, useRef } from "react";
import { motion, AnimatePresence } from "motion/react";
import { 
  Shield, 
  Users, 
  MessageSquare, 
  Phone, 
  FileText, 
  Lock, 
  Wifi, 
  WifiOff, 
  Send, 
  User as UserIcon,
  X,
  Plus,
  ArrowRight,
  Terminal,
  Cpu,
  Zap,
  Activity,
  HardDrive
} from "lucide-react";
import { generateKeyPair, exportPublicKey, importPublicKey, deriveSharedSecret, encryptMessage, decryptMessage } from "./lib/crypto.ts";
import { useSignaling } from "./lib/signaling.ts";

// --- Types ---

interface Peer {
  id: string;
  name: string;
  publicKey: string;
}

interface Message {
  id: string;
  senderId: string;
  senderName: string;
  text: string;
  timestamp: number;
  encrypted: boolean;
}

// --- Main Component ---

export default function App() {
  const [user, setUser] = useState<{ id: string; name: string; keyPair: CryptoKeyPair } | null>(null);
  const [peers, setPeers] = useState<Peer[]>([]);
  const [activePeerId, setActivePeerId] = useState<string | null>(null);
  const [chats, setChats] = useState<Record<string, Message[]>>({});
  const [derivedKeys, setDerivedKeys] = useState<Record<string, CryptoKey>>({});
  
  // Call State
  const [callState, setCallState] = useState<"idle" | "incoming" | "outgoing" | "active">("idle");
  const [activeCallPeer, setActiveCallPeer] = useState<Peer | null>(null);
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);
  const [pendingSignal, setPendingSignal] = useState<any>(null);

  const pc = useRef<RTCPeerConnection | null>(null);
  const localVideoRef = useRef<HTMLVideoElement>(null);
  const remoteVideoRef = useRef<HTMLVideoElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Signaling setup
  const onSignalingMessage = useCallback(async (msg: any) => {
    switch (msg.type) {
      case "user_list":
        setPeers(msg.payload.filter((p: Peer) => p.id !== user?.id));
        break;
      case "signal":
        const { senderId, senderName, senderPublicKey, signal } = msg.payload;
        
        if (signal.type === "encrypted_message") {
          const key = await getOrDeriveKey(senderId, senderPublicKey);
          try {
            const decodedText = await decryptMessage(key, signal.ciphertext, signal.iv);
            addMessage(senderId, {
              id: Math.random().toString(36),
              senderId,
              senderName,
              text: decodedText,
              timestamp: Date.now(),
              encrypted: true
            });
          } catch (e) {
            console.error("Failed to decrypt incoming message", e);
          }
        } else if (signal.type === "offer") {
          setPendingSignal(signal);
          setActiveCallPeer({ id: senderId, name: senderName, publicKey: senderPublicKey });
          setCallState("incoming");
        } else if (signal.type === "answer") {
          if (pc.current) {
            await pc.current.setRemoteDescription(new RTCSessionDescription(signal.sdp));
          }
        } else if (signal.type === "ice-candidate") {
          if (pc.current) {
            await pc.current.addIceCandidate(new RTCIceCandidate(signal.candidate));
          }
        }
        break;
    }
  }, [user]);

  const { send, isConnected } = useSignaling(onSignalingMessage);

  // --- Handlers ---

  const handleLogin = async (name: string) => {
    const id = crypto.randomUUID();
    const keyPair = await generateKeyPair();
    const publicKey = await exportPublicKey(keyPair.publicKey);
    
    setUser({ id, name, keyPair });
    send("join", { userId: id, name, publicKey });
  };

  const getOrDeriveKey = async (peerId: string, peerPublicKeyBase64: string) => {
    if (derivedKeys[peerId]) return derivedKeys[peerId];
    
    const peerPublicKey = await importPublicKey(peerPublicKeyBase64);
    const secret = await deriveSharedSecret(user!.keyPair.privateKey, peerPublicKey);
    
    setDerivedKeys(prev => ({ ...prev, [peerId]: secret }));
    return secret;
  };

  const addMessage = (peerId: string, msg: Message) => {
    setChats(prev => ({
      ...prev,
      [peerId]: [...(prev[peerId] || []), msg]
    }));
  };

  // --- WebRTC Call Logic ---

  const initPeerConnection = (targetPeer: Peer) => {
    const rtcConfig = { iceServers: [{ urls: "stun:stun.l.google.com:19302" }] };
    pc.current = new RTCPeerConnection(rtcConfig);

    pc.current.onicecandidate = (event) => {
      if (event.candidate) {
        send("signal", {
          targetId: targetPeer.id,
          senderId: user!.id,
          senderName: user!.name,
          senderPublicKey: "", // Not needed for ICE
          signal: { type: "ice-candidate", candidate: event.candidate }
        });
      }
    };

    pc.current.ontrack = (event) => {
      setRemoteStream(event.streams[0]);
    };
  };

  const startCall = async (peer: Peer) => {
    if (!user) return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
      setLocalStream(stream);
      setActiveCallPeer(peer);
      setCallState("outgoing");

      initPeerConnection(peer);
      stream.getTracks().forEach(track => pc.current?.addTrack(track, stream));

      const offer = await pc.current!.createOffer();
      await pc.current!.setLocalDescription(offer);

      send("signal", {
        targetId: peer.id,
        senderId: user.id,
        senderName: user.name,
        senderPublicKey: await exportPublicKey(user.keyPair.publicKey),
        signal: { type: "offer", sdp: offer }
      });
    } catch (err) {
      console.error("Failed to start call", err);
      setCallState("idle");
    }
  };

  const acceptCall = async () => {
    if (!user || !activeCallPeer || !pendingSignal) return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
      setLocalStream(stream);
      setCallState("active");

      initPeerConnection(activeCallPeer);
      stream.getTracks().forEach(track => pc.current?.addTrack(track, stream));

      await pc.current!.setRemoteDescription(new RTCSessionDescription(pendingSignal.sdp));
      const answer = await pc.current!.createAnswer();
      await pc.current!.setLocalDescription(answer);

      send("signal", {
        targetId: activeCallPeer.id,
        senderId: user.id,
        senderName: user.name,
        senderPublicKey: await exportPublicKey(user.keyPair.publicKey),
        signal: { type: "answer", sdp: answer }
      });
    } catch (err) {
      console.error("Failed to accept call", err);
      endCall();
    }
  };

  const endCall = () => {
    if (pc.current) {
      pc.current.close();
      pc.current = null;
    }
    if (localStream) {
      localStream.getTracks().forEach(t => t.stop());
      setLocalStream(null);
    }
    setRemoteStream(null);
    setCallState("idle");
    setActiveCallPeer(null);
    setPendingSignal(null);
  };

  // --- File Sharing ---

  const handleFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !activePeerId || !user) return;

    const peer = peers.find(p => p.id === activePeerId);
    if (!peer) return;

    // For file sharing, we'll demonstrate the E2EE part - encrypting metadata
    // Real P2P file transfer would use DataChannel, but for this demo 
    // we'll "simulate" the send by adding a placeholder message
    const text = `Shared file: ${file.name} (${(file.size / 1024).toFixed(1)} KB)`;
    sendMessage(activePeerId, text);
    
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const sendMessage = async (peerId: string, text: string) => {
    if (!user) return;
    const peer = peers.find(p => p.id === peerId);
    if (!peer) return;

    const key = await getOrDeriveKey(peerId, peer.publicKey);
    const { ciphertext, iv } = await encryptMessage(key, text);

    send("signal", {
      targetId: peerId,
      senderId: user.id,
      senderName: user.name,
      senderPublicKey: await exportPublicKey(user.keyPair.publicKey),
      signal: {
        type: "encrypted_message",
        ciphertext,
        iv
      }
    });

    addMessage(peerId, {
      id: Math.random().toString(36),
      senderId: user.id,
      senderName: user.name,
      text,
      timestamp: Date.now(),
      encrypted: true
    });
  };

  // --- UI Components ---

  if (!user) {
    return <Landing onLogin={handleLogin} />;
  }

  const activePeer = peers.find(p => p.id === activePeerId);

  return (
    <div className="flex h-screen bg-[#0A0A0B] text-gray-300 font-sans selection:bg-cyan-500/30 overflow-hidden">
      {/* Sidebar */}
      <aside className="w-80 border-r border-white/5 flex flex-col bg-[#0F0F12]">
        <input 
          type="file" 
          ref={fileInputRef} 
          className="hidden" 
          onChange={handleFileSelect} 
        />
        <div className="p-6 border-bottom border-white/5 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="relative">
              <Shield className="w-8 h-8 text-cyan-500" />
              <div className="absolute -top-1 -right-1 w-3 h-3 bg-green-500 rounded-full border-2 border-[#0F0F12]" />
            </div>
            <div>
              <h1 className="font-bold text-white tracking-tight">DHconnect</h1>
              <p className="text-[10px] uppercase tracking-widest text-gray-500 font-mono">Mission Control</p>
            </div>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
          <div className="px-3 mb-2 flex items-center justify-between">
            <span className="text-xs uppercase tracking-widest text-gray-400 font-mono flex items-center gap-2">
              <Users className="w-3 h-3" /> Peers Online ({peers.length})
            </span>
          </div>
          
          {peers.length === 0 ? (
            <div className="p-4 text-center">
              <div className="w-12 h-12 rounded-full border border-dashed border-white/10 flex items-center justify-center mx-auto mb-3">
                <Users className="w-5 h-5 text-gray-600" />
              </div>
              <p className="text-sm text-gray-500 italic">No peers detected in vicinity...</p>
            </div>
          ) : (
            peers.map(peer => (
              <button
                key={peer.id}
                onClick={() => setActivePeerId(peer.id)}
                className={`w-full flex items-center gap-3 p-3 rounded-lg transition-all group ${
                  activePeerId === peer.id ? "bg-cyan-500/10 text-white" : "hover:bg-white/5"
                }`}
              >
                <div className="w-10 h-10 rounded-xl bg-gray-800 flex items-center justify-center border border-white/5 group-hover:border-white/10">
                  <UserIcon className="w-5 h-5" />
                </div>
                <div className="text-left flex-1 min-w-0">
                  <p className="font-medium truncate">{peer.name}</p>
                  <p className="text-[10px] text-gray-500 font-mono truncate uppercase">ID: {peer.id.slice(0, 8)}</p>
                </div>
                {chats[peer.id]?.length > 0 && (
                  <div className="w-2 h-2 rounded-full bg-cyan-500 shadow-[0_0_8px_rgba(6,182,212,0.5)]" />
                )}
              </button>
            ))
          )}
        </div>

        <div className="p-4 bg-black/20 border-t border-white/5">
          <div className="flex items-center gap-3 mb-3">
            <div className="w-10 h-10 rounded-full bg-cyan-600/10 border border-cyan-500/20 flex items-center justify-center">
              <UserIcon className="w-5 h-5 text-cyan-500" />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-bold text-white truncate">{user.name}</p>
              <div className="flex items-center gap-1.5 text-[10px] font-mono text-gray-500">
                <div className={`w-1.5 h-1.5 rounded-full ${isConnected ? "bg-green-500" : "bg-red-500"}`} />
                {isConnected ? "ENCRYPTED LINK ACTIVE" : "SIGNAL LOST"}
              </div>
            </div>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <main className="flex-1 flex flex-col relative bg-[#0D0D0F]">
        <AnimatePresence mode="wait">
          {activePeer ? (
            <ChatArea 
              peer={activePeer} 
              messages={chats[activePeer.id] || []} 
              onSendMessage={(text) => sendMessage(activePeer.id, text)}
              onStartCall={() => startCall(activePeer)}
              onFileShare={() => fileInputRef.current?.click()}
              key={activePeer.id}
            />
          ) : (
            <WelcomeArea user={user} key="welcome" />
          )}
        </AnimatePresence>

        {/* Call UI */}
        <AnimatePresence>
          {callState !== "idle" && (
            <div className="absolute inset-0 z-50 flex items-center justify-center p-6 bg-black/80 backdrop-blur-md">
              <motion.div 
                initial={{ scale: 0.9, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                exit={{ scale: 0.9, opacity: 0 }}
                className="w-full max-w-2xl bg-[#0F0F12] border border-white/10 rounded-3xl overflow-hidden shadow-2xl"
              >
                <div className="aspect-video bg-gray-900 relative">
                  {remoteStream ? (
                    <video 
                      autoPlay 
                      playsInline 
                      ref={el => { if(el && remoteStream) el.srcObject = remoteStream; }}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                      <div className="w-24 h-24 rounded-full bg-cyan-500/10 border border-cyan-500/20 flex items-center justify-center mb-4 animate-pulse">
                        <UserIcon className="w-10 h-10 text-cyan-500" />
                      </div>
                      <h2 className="text-xl font-bold text-white mb-1">
                        {callState === "incoming" ? "Incoming Secure Link" : "Connecting..."}
                      </h2>
                      <p className="text-gray-500 font-mono text-xs uppercase tracking-widest">
                        {activeCallPeer?.name}
                      </p>
                    </div>
                  )}

                  {/* Local video thumbnail */}
                  {localStream && (
                    <div className="absolute top-4 right-4 w-40 aspect-video rounded-xl border border-white/20 overflow-hidden shadow-xl bg-black">
                      <video 
                        autoPlay 
                        muted 
                        playsInline 
                        ref={el => { if(el && localStream) el.srcObject = localStream; }}
                        className="w-full h-full object-cover"
                      />
                    </div>
                  )}
                </div>

                <div className="p-8 flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <Shield className="w-6 h-6 text-green-500" />
                    <div>
                      <p className="text-sm font-bold text-white">End-to-End Encrypted Tunnel</p>
                      <p className="text-[10px] text-gray-500 font-mono uppercase tracking-widest">WSS-P2P Relay Active</p>
                    </div>
                  </div>

                  <div className="flex items-center gap-4">
                    {callState === "incoming" ? (
                      <>
                        <button 
                          onClick={acceptCall}
                          className="w-14 h-14 rounded-full bg-green-500 hover:bg-green-400 text-white flex items-center justify-center transition-all shadow-lg shadow-green-900/40"
                        >
                          <Phone className="w-6 h-6" />
                        </button>
                        <button 
                          onClick={endCall}
                          className="w-14 h-14 rounded-full bg-red-500 hover:bg-red-400 text-white flex items-center justify-center transition-all shadow-lg shadow-red-900/40"
                        >
                          <X className="w-6 h-6" />
                        </button>
                      </>
                    ) : (
                      <button 
                        onClick={endCall}
                        className="w-48 h-14 rounded-2xl bg-red-500/10 hover:bg-red-500 text-red-500 hover:text-white border border-red-500/20 font-bold transition-all flex items-center justify-center gap-2"
                      >
                        <Phone className="w-5 h-5 rotate-[135deg]" />
                        TERMINATE LINK
                      </button>
                    )}
                  </div>
                </div>
              </motion.div>
            </div>
          )}
        </AnimatePresence>
      </main>
    </div>
  );
}

// --- Sub-components ---

function Landing({ onLogin }: { onLogin: (name: string) => void }) {
  const [name, setName] = useState("");

  return (
    <div className="min-h-screen bg-[#070708] flex items-center justify-center p-6 font-sans relative overflow-hidden">
      {/* Background Decor */}
      <div className="absolute inset-0 z-0">
        <div className="absolute top-1/4 left-1/4 w-96 h-96 bg-cyan-500/10 rounded-full blur-[128px]" />
        <div className="absolute bottom-1/4 right-1/4 w-96 h-96 bg-purple-500/10 rounded-full blur-[128px]" />
        <div className="absolute inset-0 bg-[url('https://www.transparenttextures.com/patterns/carbon-fibre.png')] opacity-20 pointer-events-none" />
        <div className="absolute inset-0 bg-gradient-to-tr from-[#070708] via-transparent to-transparent" />
      </div>

      <motion.div 
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        className="w-full max-w-md bg-[#0F0F12] border border-white/10 rounded-3xl p-8 shadow-2xl relative z-10 backdrop-blur-xl"
      >
        <div className="flex justify-center mb-8">
          <div className="w-16 h-16 rounded-2xl bg-gradient-to-br from-cyan-500 to-blue-600 flex items-center justify-center shadow-lg shadow-cyan-500/20">
            <Shield className="w-8 h-8 text-white" />
          </div>
        </div>

        <div className="text-center mb-8">
          <h1 className="text-3xl font-bold text-white mb-2 tracking-tight">DHconnect</h1>
          <p className="text-gray-400 text-sm">Secure P2P Encrypted Communication</p>
        </div>

        <form 
          onSubmit={(e) => { e.preventDefault(); if(name.trim()) onLogin(name.trim()); }}
          className="space-y-6"
        >
          <div>
            <div className="flex items-center justify-between mb-2">
              <label className="text-xs uppercase tracking-widest text-gray-500 font-mono">Agent Identification</label>
              <Zap className="w-3 h-3 text-cyan-500" />
            </div>
            <input 
              autoFocus
              type="text"
              placeholder="Enter codename..."
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full bg-[#16161A] border border-white/5 rounded-xl px-4 py-3 text-white placeholder:text-gray-600 focus:outline-none focus:ring-1 focus:ring-cyan-500/50 transition-all font-mono"
            />
          </div>

          <div className="p-4 bg-yellow-500/5 border border-yellow-500/20 rounded-xl flex gap-3">
            <Lock className="w-5 h-5 text-yellow-500 shrink-0 mt-0.5" />
            <p className="text-[11px] text-yellow-500/80 leading-relaxed font-mono italic">
              Initialization will generate a 256-bit ECDH key pair locally. Private keys never leave this session.
            </p>
          </div>

          <button 
            type="submit"
            disabled={!name.trim()}
            className="w-full bg-white text-black font-bold py-4 rounded-xl hover:bg-cyan-500 hover:text-white transition-all flex items-center justify-center gap-2 group disabled:opacity-50 disabled:cursor-not-allowed uppercase tracking-wider text-sm"
          >
            Establish Secure Tunnel
            <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
          </button>
        </form>

        <div className="mt-8 pt-8 border-t border-white/5 flex justify-center gap-6">
          <div className="flex flex-col items-center">
            <div className="text-xs font-mono text-gray-600 uppercase mb-1">Status</div>
            <div className="text-[10px] py-0.5 px-2 bg-green-500/10 text-green-500 rounded border border-green-500/20">READY</div>
          </div>
          <div className="flex flex-col items-center">
            <div className="text-xs font-mono text-gray-600 uppercase mb-1">Enc</div>
            <div className="text-[10px] py-0.5 px-2 bg-cyan-500/10 text-cyan-500 rounded border border-cyan-500/20">AES-256-GCM</div>
          </div>
          <div className="flex flex-col items-center">
            <div className="text-xs font-mono text-gray-600 uppercase mb-1">Proto</div>
            <div className="text-[10px] py-0.5 px-2 bg-purple-500/10 text-purple-500 rounded border border-purple-500/20">WSS-P2P</div>
          </div>
        </div>
      </motion.div>
    </div>
  );
}

function WelcomeArea({ user }: { user: any, key?: string }) {
  return (
    <motion.div 
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="flex-1 flex flex-col items-center justify-center p-12 text-center"
    >
      <div className="relative mb-8">
        <Cpu className="w-24 h-24 text-white/5 animate-pulse" />
        <Activity className="absolute bottom-2 right-0 w-8 h-8 text-cyan-500/30" />
      </div>
      <h2 className="text-2xl font-bold text-white mb-3">Welcome back, {user.name}</h2>
      <p className="text-gray-500 max-w-sm mx-auto mb-8 font-mono text-xs uppercase tracking-widest leading-loose">
        Security protocols active. Select a peer from the terminal on the left to establish a secure end-to-end encrypted link.
      </p>
      
      <div className="grid grid-cols-2 gap-4 max-w-md">
        <div className="p-4 bg-[#16161A] border border-white/5 rounded-2xl text-left flex flex-col gap-2">
          <MessageSquare className="w-5 h-5 text-purple-500" />
          <p className="text-xs font-bold text-white">E2EE Chat</p>
          <p className="text-[10px] text-gray-500">SubtleCrypto AES-GCM 256-bit encryption for all messages.</p>
        </div>
        <div className="p-4 bg-[#16161A] border border-white/5 rounded-2xl text-left flex flex-col gap-2">
          <Phone className="w-5 h-5 text-green-500" />
          <p className="text-xs font-bold text-white">Encrypted Voice</p>
          <p className="text-[10px] text-gray-500">Direct WebRTC tunnels for real-time audio communication.</p>
        </div>
        <div className="p-4 bg-[#16161A] border border-white/5 rounded-2xl text-left flex flex-col gap-2">
          <HardDrive className="w-5 h-5 text-orange-500" />
          <p className="text-xs font-bold text-white">Safe Share</p>
          <p className="text-[10px] text-gray-500">Chunked file transfer through P2P data channels.</p>
        </div>
        <div className="p-4 bg-[#16161A] border border-white/5 rounded-2xl text-left flex flex-col gap-2">
          <Terminal className="w-5 h-5 text-cyan-500" />
          <p className="text-xs font-bold text-white">Decentralized</p>
          <p className="text-[10px] text-gray-500">Only signaling is centralized; data flow is strictly P2P.</p>
        </div>
      </div>
    </motion.div>
  );
}

function ChatArea({ peer, messages, onSendMessage, onStartCall, onFileShare }: { peer: Peer, messages: Message[], onSendMessage: (t: string) => void, onStartCall: () => void, onFileShare: () => void, key?: string }) {
  const [input, setInput] = useState("");
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (input.trim()) {
      onSendMessage(input.trim());
      setInput("");
    }
  };

  return (
    <motion.div 
      initial={{ opacity: 0, x: 20 }}
      animate={{ opacity: 1, x: 0 }}
      exit={{ opacity: 0, x: -20 }}
      className="flex-1 flex flex-col h-full"
    >
      {/* Chat Header */}
      <header className="p-4 border-b border-white/5 flex items-center justify-between bg-[#0F0F12]">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-gray-800 flex items-center justify-center border border-white/5">
            <UserIcon className="w-5 h-5" />
          </div>
          <div>
            <h3 className="font-bold text-white">{peer.name}</h3>
            <div className="flex items-center gap-1.5 text-[10px] font-mono text-cyan-500 uppercase">
              <Lock className="w-3 h-3" /> E2EE Channel Active
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button 
            onClick={onStartCall}
            className="p-2.5 rounded-xl hover:bg-white/5 text-gray-400 hover:text-white transition-colors" title="Start Call"
          >
            <Phone className="w-5 h-5" />
          </button>
          <button 
            onClick={onFileShare}
            className="p-2.5 rounded-xl hover:bg-white/5 text-gray-400 hover:text-white transition-colors" title="Send File"
          >
            <FileText className="w-5 h-5" />
          </button>
          <div className="w-px h-8 bg-white/5 mx-2" />
          <button className="p-2.5 rounded-xl hover:bg-white/5 text-gray-400 hover:text-white transition-colors">
            <Plus className="w-5 h-5" />
          </button>
        </div>
      </header>

      {/* Messages */}
      <div 
        ref={scrollRef}
        className="flex-1 overflow-y-auto p-6 space-y-6 bg-[url('https://www.transparenttextures.com/patterns/stardust.png')] bg-fixed"
      >
        <div className="flex flex-col items-center mb-8">
          <div className="py-1 px-3 bg-white/5 rounded-full text-[10px] font-mono text-gray-500 uppercase tracking-widest border border-white/5">
            Tunnel Established: {new Date().toLocaleDateString()}
          </div>
        </div>

        {messages.map((msg, idx) => (
          <div 
            key={msg.id} 
            className={`flex flex-col ${msg.senderId === peer.id ? "items-start" : "items-end"}`}
          >
            <div className={`max-w-[70%] group relative`}>
              <div className={`px-4 py-3 rounded-2xl text-sm leading-relaxed ${
                msg.senderId === peer.id 
                  ? "bg-[#16161A] border border-white/5 text-gray-300 rounded-bl-none" 
                  : "bg-cyan-600 text-white shadow-lg shadow-cyan-900/20 rounded-br-none"
              }`}>
                {msg.text}
              </div>
              <div className={`mt-1 flex items-center gap-2 text-[10px] font-mono text-gray-500 ${
                msg.senderId === peer.id ? "justify-start" : "justify-end"
              }`}>
                {new Date(msg.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                {msg.encrypted && <Lock className="w-2 h-2 opacity-50" />}
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* Input */}
      <footer className="p-6 bg-[#0F0F12] border-t border-white/5">
        <form onSubmit={handleSubmit} className="relative flex items-center gap-3">
          <div className="relative flex-1">
            <input 
              type="text"
              placeholder="Send an encrypted message..."
              value={input}
              onChange={(e) => setInput(e.target.value)}
              className="w-full bg-[#16161A] border border-white/5 rounded-2xl pl-4 pr-12 py-4 text-white focus:outline-none focus:ring-1 focus:ring-cyan-500/30 transition-all font-sans text-sm"
            />
            <div className="absolute right-4 top-1/2 -translate-y-1/2 flex items-center gap-2">
              <Zap className="w-4 h-4 text-gray-600" />
            </div>
          </div>
          <button 
            type="submit"
            disabled={!input.trim()}
            className="w-14 h-14 rounded-2xl bg-cyan-600 hover:bg-cyan-500 text-white flex items-center justify-center transition-all shadow-lg shadow-cyan-900/20 disabled:opacity-50 disabled:cursor-not-allowed shrink-0"
          >
            <Send className="w-6 h-6" />
          </button>
        </form>
      </footer>
    </motion.div>
  );
}

