import { useCallback, useEffect, useRef, useState } from 'react';
import type { PenId } from '@/data/pens';
import type { HouseRules } from '@/data/rules';
import { ClassroomSoundEngine } from '@/engine/audio/soundEngine';
import { computeRoundSpawnSlots, STANDARD_DESK } from '@/engine/physics/constants';
import { ensureRapierReady, PenPhysicsWorld } from '@/engine/physics/physicsWorld';
import type { ArenaId } from '@/engine/physics/types';
import { Replay3DStage } from '@/engine/replay/replay3DStage';
import {
  REPLAY_DEFAULT_SPEED,
  type ReplayCameraMode,
  type ReplayClip,
  type ReplayPlaybackState,
  type ReplayRecordedEvent,
  type ReplaySpeed,
} from '@/engine/replay/types';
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
import { ReplayOverlay } from '@/ui/ReplayOverlay';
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

function soundRateForReplaySpeed(speed: ReplaySpeed): number {
  switch (speed) {
    case 1:
      return 1.0;
    case 0.5:
      return 0.72;
    case 0.25:
      return 0.54;
    case 0.1:
      return 0.42;
  }
}

export function App() {
  const viewportElRef = useRef<HTMLDivElement | null>(null);
  const replayStageElRef = useRef<HTMLDivElement | null>(null);
  const physicsRef = useRef<PenPhysicsWorld | null>(null);
  const viewportRef = useRef<GameViewport | null>(null);
  const replayStageRef = useRef<Replay3DStage | null>(null);
  const soundRef = useRef<ClassroomSoundEngine | null>(null);
  const localCtrlRef = useRef<LocalMatchController | null>(null);
  const friendCtrlRef = useRef<FriendRoomController | null>(null);
  const myPlayerIdRef = useRef<string>('');

  const [engineReady, setEngineReady] = useState(false);
  const [screen, setScreen] = useState<Screen>('entry');
  const [joinCode, setJoinCode] = useState('');
  const [joinAsSpectator, setJoinAsSpectator] = useState(false);
  const [snapshot, setSnapshot] = useState<MatchStateSnapshot | null>(null);
  const [activeReplayClip, setActiveReplayClip] = useState<ReplayClip | null>(null);
  const [replayState, setReplayState] = useState<ReplayPlaybackState | null>(null);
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

  const handleReplayAudioEvent = useCallback((ev: ReplayRecordedEvent, speed: ReplaySpeed) => {
    const rate = soundRateForReplaySpeed(speed);
    if (ev.kind === 'pen-pen' && ev.penIdB) {
      soundRef.current?.playPenClack(ev.penIdA, ev.penIdB, ev.intensity, ev.partA, ev.partB, rate);
      if (ev.intensity >= 0.44 && speed < 1) {
        soundRef.current?.playSlowMoImpact(ev.intensity, rate);
      }
    } else if (ev.kind === 'pen-floor') {
      soundRef.current?.playFloorDrop(ev.intensity, rate);
      if (speed < 1) {
        soundRef.current?.playSlowMoImpact(0.88, rate);
      }
    } else if (ev.kind === 'pen-desk') {
      soundRef.current?.playDeskTap(ev.intensity, rate);
    } else if (ev.kind === 'fall' && speed < 1) {
      soundRef.current?.playSlowMoImpact(0.95, rate);
    }
  }, []);

  const closeActiveReplay = useCallback((resumeLocalAdvance = true) => {
    replayStageRef.current?.dispose();
    replayStageRef.current = null;
    viewportRef.current?.setRenderPaused(false);
    viewportRef.current?.skipReplay(false);
    setActiveReplayClip(null);
    setReplayState(null);
    if (resumeLocalAdvance) {
      localCtrlRef.current?.resumeRoundAdvance();
    }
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

  // Mount dedicated 3D Cinematic Replay Stage when activeReplayClip is set
  // Automatically falls back to GameViewport's built-in replay if a secondary WebGL context fails
  useEffect(() => {
    if (!activeReplayClip) return;
    const container = replayStageElRef.current;
    if (!container) return;

    let stage: Replay3DStage | null = null;
    try {
      viewportRef.current?.setRenderPaused(true);
      stage = new Replay3DStage(container, activeReplayClip, REPLAY_DEFAULT_SPEED, {
        onStateChange: (state) => {
          setReplayState(state);
        },
        onReplayEvent: (ev, speed) => {
          handleReplayAudioEvent(ev, speed);
        },
        onComplete: () => {
          closeActiveReplay(true);
        },
        onContextLost: () => {
          // Seamless fallback to primary gameplay renderer's lightweight replay
          replayStageRef.current?.dispose();
          replayStageRef.current = null;
          viewportRef.current?.setRenderPaused(false);
          viewportRef.current?.startReplay(activeReplayClip, REPLAY_DEFAULT_SPEED);
        },
      });
      replayStageRef.current = stage;
    } catch {
      viewportRef.current?.setRenderPaused(false);
      viewportRef.current?.startReplay(activeReplayClip, REPLAY_DEFAULT_SPEED);
    }

    return () => {
      stage?.dispose();
      if (replayStageRef.current === stage) {
        replayStageRef.current = null;
      }
      viewportRef.current?.setRenderPaused(false);
    };
  }, [activeReplayClip, closeActiveReplay, handleReplayAudioEvent]);

  // Keyboard shortcuts during cinematic replay
  useEffect(() => {
    if (!replayState?.active) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        e.preventDefault();
        if (replayStageRef.current) replayStageRef.current.togglePaused();
        else viewportRef.current?.toggleReplayPaused();
      } else if (e.code === 'Escape') {
        e.preventDefault();
        closeActiveReplay(true);
      } else if (e.key === '1') {
        if (replayStageRef.current) replayStageRef.current.setSpeed(1);
        else viewportRef.current?.setReplaySpeed(1);
      } else if (e.key === '2') {
        if (replayStageRef.current) replayStageRef.current.setSpeed(0.5);
        else viewportRef.current?.setReplaySpeed(0.5);
      } else if (e.key === '3') {
        if (replayStageRef.current) replayStageRef.current.setSpeed(0.25);
        else viewportRef.current?.setReplaySpeed(0.25);
      } else if (e.key === '4') {
        if (replayStageRef.current) replayStageRef.current.setSpeed(0.1);
        else viewportRef.current?.setReplaySpeed(0.1);
      } else if (e.key === 'r' || e.key === 'R') {
        replayStageRef.current?.resetCamera();
      } else if (e.key === 'c' || e.key === 'C') {
        replayStageRef.current?.cycleCameraMode();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [closeActiveReplay, replayState?.active]);

  // Boot headless Rapier3D WASM + Three.js Classroom Viewport immediately on mount
  useEffect(() => {
    let cancelled = false;
    const container = viewportElRef.current;
    if (!container) return;

    void ensureRapierReady().then(() => {
      if (cancelled) return;
      const physics = new PenPhysicsWorld(STANDARD_DESK);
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
          const vp = viewportRef.current;
          const localCtrl = localCtrlRef.current;
          const friendCtrl = friendCtrlRef.current;

          if (localCtrl) {
            const preSnap = localCtrl.getSnapshot();
            const shooterSeat = localCtrl.getLastShotShooterSeat();
            const shotKey = `local:${preSnap.matchesPlayed}:${preSnap.roundNumber}:${preSnap.turnNumber}`;
            localCtrl.onSimulationSettled(transforms, droppedOrder);
            const postSnap = localCtrl.getSnapshot();
            const outcome = postSnap.lastOutcome;

            // Show the 3D cinematic replay ONLY on the final match-winning score
            if (
              vp &&
              postSnap.phase === 'match-over' &&
              postSnap.matchWinnerSeatIndex !== null &&
              outcome &&
              outcome.newlyEliminated.length > 0
            ) {
              const clip = vp.extractReplayForShot({
                shotKey,
                shooterSeatIndex: shooterSeat,
                newlyEliminated: outcome.newlyEliminated,
                isDoubleOut: outcome.kind === 'double-out-replay',
                isSelfOut: outcome.kind === 'self-out',
              });
              if (clip) {
                setActiveReplayClip(clip);
              }
            }
          } else if (friendCtrl) {
            const preSnap = friendCtrl.getSnapshot();
            const shooterSeat = preSnap.activeSeatIndex;
            const shotKey = `friend:${preSnap.matchesPlayed}:${preSnap.roundNumber}:${preSnap.turnNumber}`;
            friendCtrl.onSimulationSettled(transforms, droppedOrder);
            const postSnap = friendCtrl.getSnapshot();
            const outcome = postSnap.lastOutcome;

            // Show the 3D cinematic replay ONLY on the final match-winning score
            if (
              vp &&
              postSnap.phase === 'match-over' &&
              postSnap.matchWinnerSeatIndex !== null &&
              outcome &&
              outcome.newlyEliminated.length > 0
            ) {
              const clip = vp.extractReplayForShot({
                shotKey,
                shooterSeatIndex: shooterSeat,
                newlyEliminated: outcome.newlyEliminated,
                isDoubleOut: outcome.kind === 'double-out-replay',
                isSelfOut: outcome.kind === 'self-out',
              });
              if (clip) {
                setActiveReplayClip(clip);
              }
            }
          }
        },
        onReplayStateChange: (state) => {
          if (!replayStageRef.current) {
            setReplayState(state);
          }
        },
        onReplayEvent: (ev, speed) => {
          if (!replayStageRef.current) {
            handleReplayAudioEvent(ev, speed);
          }
        },
        onReplayFinished: () => {
          if (!replayStageRef.current) {
            setActiveReplayClip(null);
            setReplayState(null);
            localCtrlRef.current?.resumeRoundAdvance();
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
      replayStageRef.current?.dispose();
      replayStageRef.current = null;
      localCtrlRef.current?.dispose();
      friendCtrlRef.current?.dispose();
      viewportRef.current?.dispose();
      physicsRef.current?.dispose();
      viewportRef.current = null;
      physicsRef.current = null;
      localCtrlRef.current = null;
      friendCtrlRef.current = null;
    };
  }, [handleReplayAudioEvent]);

  // Keep 3D Viewport & surface audio synchronized with active match snapshot
  useEffect(() => {
    const vp = viewportRef.current;
    if (!vp || !snapshot) return;

    soundRef.current?.setSurface(snapshot.desk.soundSurface ?? 'wood');

    if (snapshot.phase === 'lobby') {
      closeActiveReplay(false);
      vp.clearReplayHistory();
      vp.setTurnState(0, false, false);
      return;
    }

    const replayRunning = Boolean(activeReplayClip || vp.isReplaying());
    vp.syncDeskAndPens(
      snapshot.desk,
      snapshot.seats.map((s) => ({ seatIndex: s.seatIndex, penId: s.penId })),
    );
    if (snapshot.transforms.length > 0 && snapshot.phase !== 'simulating' && !replayRunning) {
      vp.snapMeshesToTransforms(snapshot.transforms);
    }

    const isLocalTurn = computeIsLocalTurn(snapshot, myPlayerIdRef.current);
    const canAim =
      snapshot.phase === 'aiming' &&
      isLocalTurn &&
      !snapshot.pausedForDisconnect &&
      !snapshot.isSpectator &&
      !replayRunning;
    vp.setTurnState(snapshot.activeSeatIndex, canAim, snapshot.phase === 'simulating');
  }, [activeReplayClip, closeActiveReplay, snapshot]);

  const teardownControllers = useCallback(() => {
    closeActiveReplay(false);
    localCtrlRef.current?.dispose();
    friendCtrlRef.current?.dispose();
    localCtrlRef.current = null;
    friendCtrlRef.current = null;
    setWalkMode(false);
    viewportRef.current?.clearReplayHistory();
    viewportRef.current?.setWalkMode(false);
    setRoomError(null);
  }, [closeActiveReplay]);

  const handleLeaveToMenu = useCallback(() => {
    teardownControllers();
    setSnapshot(null);
    setJoinCode('');
    setJoinAsSpectator(false);
    setScreen('entry');
    soundRef.current?.setSurface('wood');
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
    (seats: LocalSetupSeat[], rules: HouseRules, arenaId: ArenaId, matchesPlayed = 0) => {
      const physics = physicsRef.current;
      if (!physics) return;
      teardownControllers();

      const ctrl = new LocalMatchController(
        physics,
        { seats, rules, arenaId, matchesPlayed },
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
      soundRef.current?.setSurface(ctrl.getSnapshot().desk.soundSurface ?? 'wood');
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
        closeActiveReplay(false);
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
  }, [closeActiveReplay, showReaction, teardownControllers]);

  const handleCreateFriendRoom = useCallback(
    async (opts: {
      name: string;
      maxPlayers: number;
      penId: PenId;
      rules: HouseRules;
      arenaId: ArenaId;
    }) => {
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
  const replayActive = Boolean(activeReplayClip || replayState?.active);

  return (
    <div className="app-shell">
      <InAppBanner />

      {/* Live 3D classroom arena canvas */}
      <div ref={viewportElRef} className="viewport-layer" />

      {/* Dedicated Full-3D 360° Cinematic Replay Stage (mounted strictly during replay, disposed immediately on exit) */}
      {activeReplayClip && (
        <div ref={replayStageElRef} className="replay-stage-layer" />
      )}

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
            replayActive={replayActive}
            onToggleWalkMode={() => {
              const next = !walkMode;
              setWalkMode(next);
              viewportRef.current?.setWalkMode(next);
            }}
            onResetView={() => viewportRef.current?.resetCamera()}
            onOpenSound={() => setShowSound(true)}
            onOpenRules={() => setShowHowTo(true)}
            onRestart={() => {
              closeActiveReplay(false);
              viewportRef.current?.clearReplayHistory();
              localCtrlRef.current?.playAgain();
            }}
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
            hideDuringReplay={replayActive}
            onPlayAgain={() => {
              closeActiveReplay(false);
              viewportRef.current?.clearReplayHistory();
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

          {replayState?.active && (
            <ReplayOverlay
              state={replayState}
              onTogglePlayPause={() => {
                if (replayStageRef.current) replayStageRef.current.togglePaused();
                else viewportRef.current?.toggleReplayPaused();
              }}
              onSetSpeed={(spd) => {
                if (replayStageRef.current) replayStageRef.current.setSpeed(spd);
                else viewportRef.current?.setReplaySpeed(spd);
              }}
              onSetCameraMode={(mode: ReplayCameraMode) => {
                if (replayStageRef.current) replayStageRef.current.setCameraMode(mode);
                else viewportRef.current?.setReplayCameraMode(mode);
              }}
              onResetCamera={() => replayStageRef.current?.resetCamera()}
              onToggleDof={
                replayStageRef.current
                  ? () => replayStageRef.current?.setDofEnabled(!replayState.dofEnabled)
                  : undefined
              }
              onRestart={() => {
                if (replayStageRef.current) replayStageRef.current.restart();
                else viewportRef.current?.restartReplay();
              }}
              onSeek={(frac) => {
                if (replayStageRef.current) replayStageRef.current.seek(frac);
                else viewportRef.current?.seekReplay(frac);
              }}
              onSkip={() => closeActiveReplay(true)}
              onClickSound={clickSound}
            />
          )}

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
