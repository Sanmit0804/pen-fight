import { useCallback, useEffect, useRef, useState } from 'react';
import type { PenId } from '@/data/pens';
import type { HouseRules } from '@/data/rules';
import { ClassroomSoundEngine } from '@/engine/audio/soundEngine';
import { computeRoundSpawnSlots, STANDARD_DESK } from '@/engine/physics/constants';
import { ensureRapierReady, PenPhysicsWorld } from '@/engine/physics/physicsWorld';
import { GameViewport } from '@/engine/scene/gameViewport';
import { FriendRoomController } from '@/modes/friend/friendController';
import { LocalMatchController, type LocalSetupSeat } from '@/modes/local/localController';
import type { MatchStateSnapshot } from '@/modes/types';
import { BlackboardHUD } from '@/ui/BlackboardHUD';
import { EntrySheet } from '@/ui/EntrySheet';
import { FixtureCard } from '@/ui/FixtureCard';
import { FriendLobby, FriendSetupCard } from '@/ui/FriendLobby';
import { HowToPlayCard } from '@/ui/HowToPlayCard';
import { InAppBanner } from '@/ui/InAppBanner';
import { MatchOverlay } from '@/ui/MatchOverlay';
import { SoundMixer } from '@/ui/SoundMixer';
import { parseEntryQuery } from '@/utils/roomCode';
import { getOrCreatePlayerId, type AudioPrefs } from '@/utils/storage';

type Screen =
  | 'entry'
  | 'local-setup'
  | 'friend-create'
  | 'friend-join'
  | 'friend-lobby'
  | 'playing';

export function App() {
  const viewportElRef = useRef<HTMLDivElement | null>(null);
  const physicsRef = useRef<PenPhysicsWorld | null>(null);
  const viewportRef = useRef<GameViewport | null>(null);
  const soundRef = useRef<ClassroomSoundEngine | null>(null);
  const localCtrlRef = useRef<LocalMatchController | null>(null);
  const friendCtrlRef = useRef<FriendRoomController | null>(null);
  const myPlayerIdRef = useRef<string>('');

  const [engineReady, setEngineReady] = useState(false);
  const [screen, setScreen] = useState<Screen>('entry');
  const [joinCode, setJoinCode] = useState('');
  const [joinAsSpectator, setJoinAsSpectator] = useState(false);
  const [snapshot, setSnapshot] = useState<MatchStateSnapshot | null>(null);
  const [walkMode, setWalkMode] = useState(false);
  const [showSound, setShowSound] = useState(false);
  const [showHowTo, setShowHowTo] = useState(false);
  const [audioPrefs, setAudioPrefs] = useState<AudioPrefs>(() => {
    const s = new ClassroomSoundEngine();
    soundRef.current = s;
    return s.getPrefs();
  });
  const [roomError, setRoomError] = useState<string | null>(null);
  const [reactionToast, setReactionToast] = useState<string | null>(null);

  const unlockAudio = useCallback(() => {
    soundRef.current?.unlock();
  }, []);

  const clickSound = useCallback(() => {
    soundRef.current?.unlock();
    soundRef.current?.playUiClick();
  }, []);

  const showReaction = useCallback((emoji: string, fromName: string) => {
    setReactionToast(`${fromName}: ${emoji}`);
    soundRef.current?.playCrowdOooh();
    setTimeout(() => {
      setReactionToast((cur) => (cur === `${fromName}: ${emoji}` ? null : cur));
    }, 2200);
  }, []);

  // Initialize player UUID & parse invite URL deep links (?room=XXXXXX or ?watch=XXXXXX)
  useEffect(() => {
    myPlayerIdRef.current = getOrCreatePlayerId();
    const query = parseEntryQuery(window.location.search);
    if (query.roomCode) {
      setJoinCode(query.roomCode);
      setJoinAsSpectator(false);
      setScreen('friend-join');
    } else if (query.watchCode) {
      setJoinCode(query.watchCode);
      setJoinAsSpectator(true);
      setScreen('friend-join');
    }
  }, []);

  // Unlock Web Audio cleanly on first interaction anywhere
  useEffect(() => {
    const onFirstGesture = () => {
      unlockAudio();
      window.removeEventListener('pointerdown', onFirstGesture);
    };
    window.addEventListener('pointerdown', onFirstGesture, { passive: true });
    return () => window.removeEventListener('pointerdown', onFirstGesture);
  }, [unlockAudio]);

  // Boot headless Rapier3D WASM + Three.js Classroom Viewport immediately on mount
  useEffect(() => {
    let cancelled = false;
    const container = viewportElRef.current;
    if (!container) return;

    void ensureRapierReady().then(() => {
      if (cancelled) return;
      const physics = new PenPhysicsWorld(STANDARD_DESK);
      // Showcase two iconic pens resting naturally on the desk behind the Entry Sheet
      const slots = computeRoundSpawnSlots(2, STANDARD_DESK, 0);
      physics.resetWorld(STANDARD_DESK, [
        { seatIndex: 0, penId: '045', x: slots[0]!.x, z: slots[0]!.z, yaw: slots[0]!.yaw },
        { seatIndex: 1, penId: 'trimax', x: slots[1]!.x, z: slots[1]!.z, yaw: slots[1]!.yaw },
      ]);
      physicsRef.current = physics;

      const viewport = new GameViewport(container, STANDARD_DESK, physics, {
        onFlickLaunch: (penId, power) => {
          soundRef.current?.playFlickLaunch(penId, power);
        },
        onCollisionEvent: (ev) => {
          if (ev.kind === 'pen-pen' && ev.penIdB) {
            soundRef.current?.playPenClack(ev.penIdA, ev.penIdB, ev.intensity, ev.partA, ev.partB);
          } else if (ev.kind === 'pen-floor') {
            soundRef.current?.playFloorDrop(ev.intensity);
            viewportRef.current?.triggerKnockoutEffect();
          } else if (ev.kind === 'pen-desk') {
            soundRef.current?.playDeskTap(ev.intensity);
          }
        },
        onSlideSpeed: (speed) => {
          soundRef.current?.updateSlideSpeed(speed);
        },
        onShotReleased: (shot) => {
          if (localCtrlRef.current) {
            localCtrlRef.current.submitShot(shot);
          } else if (friendCtrlRef.current) {
            friendCtrlRef.current.submitShot(shot);
          }
        },
        onSimulationSettled: (transforms, droppedOrder) => {
          if (localCtrlRef.current) {
            localCtrlRef.current.onSimulationSettled(transforms, droppedOrder);
          } else if (friendCtrlRef.current) {
            friendCtrlRef.current.onSimulationSettled(transforms, droppedOrder);
          }
        },
        onExitWalkMode: () => {
          setWalkMode(false);
        },
      });
      viewport.syncDeskAndPens(STANDARD_DESK, [
        { seatIndex: 0, penId: '045' },
        { seatIndex: 1, penId: 'trimax' },
      ]);
      viewportRef.current = viewport;
      setEngineReady(true);
    });

    return () => {
      cancelled = true;
      localCtrlRef.current?.dispose();
      friendCtrlRef.current?.dispose();
      viewportRef.current?.dispose();
      physicsRef.current?.dispose();
      viewportRef.current = null;
      physicsRef.current = null;
      localCtrlRef.current = null;
      friendCtrlRef.current = null;
    };
  }, []);

  // Keep 3D Viewport synchronized with active match snapshot
  useEffect(() => {
    const vp = viewportRef.current;
    if (!vp || !snapshot) return;

    if (snapshot.phase === 'lobby') {
      vp.setTurnState(0, false, false);
      return;
    }

    vp.syncDeskAndPens(
      snapshot.desk,
      snapshot.seats.map((s) => ({ seatIndex: s.seatIndex, penId: s.penId })),
    );
    if (snapshot.transforms.length > 0 && snapshot.phase !== 'simulating') {
      vp.snapMeshesToTransforms(snapshot.transforms);
    }

    const isLocalTurn = computeIsLocalTurn(snapshot, myPlayerIdRef.current);
    const canAim =
      snapshot.phase === 'aiming' && isLocalTurn && !snapshot.pausedForDisconnect && !snapshot.isSpectator;
    vp.setTurnState(snapshot.activeSeatIndex, canAim, snapshot.phase === 'simulating');
  }, [snapshot]);

  const teardownControllers = useCallback(() => {
    localCtrlRef.current?.dispose();
    friendCtrlRef.current?.dispose();
    localCtrlRef.current = null;
    friendCtrlRef.current = null;
    setWalkMode(false);
    viewportRef.current?.setWalkMode(false);
    setRoomError(null);
  }, []);

  const handleLeaveToMenu = useCallback(() => {
    teardownControllers();
    setSnapshot(null);
    setJoinCode('');
    setJoinAsSpectator(false);
    setScreen('entry');
    if (window.location.search) {
      window.history.replaceState({}, '', window.location.pathname);
    }
    const physics = physicsRef.current;
    const vp = viewportRef.current;
    if (physics && vp) {
      const slots = computeRoundSpawnSlots(2, STANDARD_DESK, 0);
      physics.resetWorld(STANDARD_DESK, [
        { seatIndex: 0, penId: '045', x: slots[0]!.x, z: slots[0]!.z, yaw: slots[0]!.yaw },
        { seatIndex: 1, penId: 'trimax', x: slots[1]!.x, z: slots[1]!.z, yaw: slots[1]!.yaw },
      ]);
      vp.syncDeskAndPens(STANDARD_DESK, [
        { seatIndex: 0, penId: '045' },
        { seatIndex: 1, penId: 'trimax' },
      ]);
      vp.setTurnState(0, false, false);
    }
  }, [teardownControllers]);

  const handleStartLocal = useCallback(
    (seats: LocalSetupSeat[], rules: HouseRules, matchesPlayed = 0) => {
      const physics = physicsRef.current;
      if (!physics) return;
      teardownControllers();

      const ctrl = new LocalMatchController(
        physics,
        { seats, rules, matchesPlayed },
        {
          onRoundWinner: (_wName, isMatchWin, isDoubleOut) => {
            if (isDoubleOut) {
              soundRef.current?.playCrowdDoubleOut();
            } else if (isMatchWin) {
              soundRef.current?.playChalkWrite();
              soundRef.current?.playMatchWin();
            } else {
              soundRef.current?.playChalkWrite();
              soundRef.current?.playRoundWin();
            }
          },
        },
      );
      localCtrlRef.current = ctrl;
      soundRef.current?.playSchoolBell();
      ctrl.subscribe((snap) => setSnapshot(snap));
      setScreen('playing');
    },
    [teardownControllers],
  );

  const attachFriendController = useCallback((): FriendRoomController | null => {
    const physics = physicsRef.current;
    if (!physics) return null;
    teardownControllers();

    const ctrl = new FriendRoomController(physics, myPlayerIdRef.current, 'Player', {
      onRoundWinner: (_w, isMatchWin, isDoubleOut) => {
        if (isDoubleOut) soundRef.current?.playCrowdDoubleOut();
        else if (isMatchWin) {
          soundRef.current?.playChalkWrite();
          soundRef.current?.playMatchWin();
        } else {
          soundRef.current?.playChalkWrite();
          soundRef.current?.playRoundWin();
        }
      },
      onMatchStartBell: () => {
        soundRef.current?.playSchoolBell();
      },
      onRemoteShotAccepted: (shot) => {
        const seat = friendCtrlRef.current?.getSnapshot().seats.find((s) => s.seatIndex === shot.seatIndex);
        if (seat) soundRef.current?.playFlickLaunch(seat.penId, shot.power);
        viewportRef.current?.setTurnState(shot.seatIndex, false, true);
      },
      onSpectatorReaction: (emoji, fromName) => {
        showReaction(emoji, fromName);
      },
      onError: (msg) => {
        setRoomError(msg);
      },
    });
    friendCtrlRef.current = ctrl;
    ctrl.subscribe((snap) => {
      setSnapshot(snap);
      if (!snap.roomCode) return;
      if (snap.phase === 'lobby' && !snap.isSpectator) {
        setScreen('friend-lobby');
      } else {
        setScreen('playing');
      }
    });
    return ctrl;
  }, [showReaction, teardownControllers]);

  const handleCreateFriendRoom = useCallback(
    async (opts: { name: string; maxPlayers: number; penId: PenId; rules: HouseRules }) => {
      const ctrl = attachFriendController();
      if (!ctrl) return;
      setRoomError(null);
      try {
        const code = await ctrl.createRoom(opts);
        window.history.replaceState({}, '', `${window.location.pathname}?room=${code}`);
        setScreen('friend-lobby');
      } catch (err) {
        setRoomError(err instanceof Error ? err.message : 'Could not open room.');
      }
    },
    [attachFriendController],
  );

  const handleJoinFriendRoom = useCallback(
    async (opts: { name: string; code: string; penId: PenId; role: 'player' | 'spectator' }) => {
      const ctrl = attachFriendController();
      if (!ctrl) return;
      setRoomError(null);
      try {
        await ctrl.joinRoom(opts);
        setScreen(opts.role === 'spectator' ? 'playing' : 'friend-lobby');
      } catch (err) {
        setRoomError(
          err instanceof Error
            ? err.message
            : 'This desk is full or has closed. Open a fresh desk to play.',
        );
      }
    },
    [attachFriendController],
  );

  const handleAudioChange = useCallback((partial: Partial<AudioPrefs>) => {
    const next = soundRef.current?.updatePrefs(partial);
    if (next) setAudioPrefs(next);
  }, []);

  const isLocalTurn = snapshot ? computeIsLocalTurn(snapshot, myPlayerIdRef.current) : false;

  return (
    <div className="app-shell">
      <InAppBanner />

      {/* Live 3D classroom wooden desk canvas */}
      <div ref={viewportElRef} className="viewport-layer" />

      {/* Pre-match loading micro-status only while WASM initializes (<200ms) */}
      {!engineReady && (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            zIndex: 5,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontFamily: 'var(--hand)',
            fontSize: '1.6rem',
            color: 'var(--chalk)',
          }}
        >
          Setting up the desk...
        </div>
      )}

      {/* Entry Sheet ("pick your fight") */}
      {engineReady && screen === 'entry' && (
        <EntrySheet
          onStartLocal={() => setScreen('local-setup')}
          onCreateFriendRoom={() => {
            setRoomError(null);
            setScreen('friend-create');
          }}
          onJoinFriendCode={(code) => {
            setRoomError(null);
            setJoinCode(code);
            setJoinAsSpectator(false);
            setScreen('friend-join');
          }}
          onOpenHowToPlay={() => setShowHowTo(true)}
          onOpenSound={() => setShowSound(true)}
          onClickSound={clickSound}
          externalError={roomError}
        />
      )}

      {/* Local Pass-and-Play Fixture Card */}
      {screen === 'local-setup' && (
        <FixtureCard
          onStart={handleStartLocal}
          onBack={() => setScreen('entry')}
          onClickSound={clickSound}
        />
      )}

      {/* Online Friend Setup */}
      {(screen === 'friend-create' || screen === 'friend-join') && (
        <FriendSetupCard
          mode={screen === 'friend-create' ? 'create' : 'join'}
          joinCode={joinCode}
          isSpectator={joinAsSpectator}
          error={roomError}
          onCreate={(opts) => {
            void handleCreateFriendRoom(opts);
          }}
          onJoin={(opts) => {
            void handleJoinFriendRoom(opts);
          }}
          onBack={handleLeaveToMenu}
          onSwitchToCreate={() => {
            setRoomError(null);
            setScreen('friend-create');
          }}
          onClickSound={clickSound}
        />
      )}

      {/* Online Friend Room Lobby */}
      {screen === 'friend-lobby' && snapshot && friendCtrlRef.current && (
        <FriendLobby
          snapshot={snapshot}
          myPlayerId={myPlayerIdRef.current}
          transportKind={friendCtrlRef.current.getTransportKind()}
          maxPlayers={friendCtrlRef.current.getMaxPlayers()}
          canStartEarly={friendCtrlRef.current.canHostStartEarly()}
          onStartNow={() => {
            friendCtrlRef.current?.startNow();
          }}
          onUpdateChoice={(name, penId, ready) => {
            friendCtrlRef.current?.updateMyLobbyChoice(name, penId, ready);
          }}
          onLeave={handleLeaveToMenu}
          onClickSound={clickSound}
        />
      )}

      {/* Live Blackboard HUD */}
      {screen === 'playing' && snapshot && (
        <>
          <BlackboardHUD
            snapshot={snapshot}
            isLocalTurn={isLocalTurn}
            walkMode={walkMode}
            onToggleWalkMode={() => {
              const next = !walkMode;
              setWalkMode(next);
              viewportRef.current?.setWalkMode(next);
            }}
            onResetView={() => viewportRef.current?.resetCamera()}
            onOpenSound={() => setShowSound(true)}
            onOpenRules={() => setShowHowTo(true)}
            onRestart={() => localCtrlRef.current?.playAgain()}
            onLeaveDesk={handleLeaveToMenu}
            onSendReaction={
              snapshot.isSpectator
                ? (emoji) => friendCtrlRef.current?.sendSpectatorReaction(emoji)
                : undefined
            }
            onClickSound={clickSound}
          />

          <MatchOverlay
            snapshot={snapshot}
            onPlayAgain={() => {
              if (localCtrlRef.current) localCtrlRef.current.playAgain();
              else if (friendCtrlRef.current) friendCtrlRef.current.requestRematch();
            }}
            onSaveAndExit={
              snapshot.mode === 'local' && snapshot.seats.length >= 4
                ? () => {
                    localCtrlRef.current?.persistPartyState();
                    handleLeaveToMenu();
                  }
                : undefined
            }
            onBackToMenu={handleLeaveToMenu}
            onClickSound={clickSound}
          />

          {reactionToast && <div className="floating-toast">{reactionToast}</div>}
        </>
      )}

      {/* Global Overlays */}
      {showSound && (
        <SoundMixer
          prefs={audioPrefs}
          onChange={handleAudioChange}
          onClose={() => setShowSound(false)}
          onClickSound={clickSound}
        />
      )}
      {showHowTo && <HowToPlayCard onClose={() => setShowHowTo(false)} />}
    </div>
  );
}

function computeIsLocalTurn(snap: MatchStateSnapshot, myPlayerId: string): boolean {
  if (snap.mode === 'local') return true;
  if (snap.isSpectator) return false;
  const activeSeat = snap.seats.find((s) => s.seatIndex === snap.activeSeatIndex);
  return activeSeat?.playerId === myPlayerId;
}
