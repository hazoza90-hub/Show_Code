import { useEffect, useRef, useState } from 'react';
import type { AgentKind } from '../../../../shared/types/events';
import { useAppStore } from '../../store/useAppStore';
import { computeFlightVector, type MiniBotTool } from '../../lib/agentPresence';
import { AgentRobotAvatar } from './AgentRobotAvatar';

interface ActiveFlight {
  id: string;
  agent: AgentKind;
  tool: MiniBotTool;
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  returning: boolean;
}

function FlightRunner({
  flight,
  onDone,
}: {
  flight: ActiveFlight;
  onDone: (id: string) => void;
}) {
  const elRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = elRef.current;
    if (!el || typeof el.animate !== 'function') {
      onDone(flight.id);
      return;
    }

    const vec = computeFlightVector(flight.fromX, flight.fromY, flight.toX, flight.toY);
    const anim = el.animate(
      [
        {
          transform: `translate3d(${vec.startX}px, ${vec.startY}px, 0) scale(${flight.returning ? 0.96 : 0.72})`,
          opacity: 0.95,
        },
        {
          transform: `translate3d(${vec.midX}px, ${vec.midY}px, 0) scale(1.06)`,
          opacity: 1,
          offset: 0.48,
        },
        {
          transform: `translate3d(${vec.endX}px, ${vec.endY}px, 0) scale(${flight.returning ? 0.52 : 0.96})`,
          opacity: flight.returning ? 0.12 : 0.95,
        },
      ],
      {
        duration: flight.returning ? 480 : 420,
        easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
        fill: 'forwards',
      }
    );

    const handleFinish = () => onDone(flight.id);
    anim.addEventListener('finish', handleFinish);
    anim.addEventListener('cancel', handleFinish);
    return () => {
      anim.removeEventListener('finish', handleFinish);
      anim.removeEventListener('cancel', handleFinish);
      anim.cancel();
    };
  }, [flight, onDone]);

  return (
    <div
      ref={elRef}
      aria-hidden="true"
      className="pointer-events-none fixed top-0 left-0 z-50"
      style={{
        filter: 'drop-shadow(0 0 8px var(--accent-glow))',
      }}
    >
      <AgentRobotAvatar agent={flight.agent} tool={flight.tool} size="mini" working />
    </div>
  );
}

/**
 * Global GPU-accelerated layer guaranteeing STRICTLY ONE mini bot per active file
 * (plus one dedicated terminal bot). Launches from the active Mother Robot anchor
 * to the target pane and returns smoothly to the Mother Robot once work finishes.
 */
export function RobotSwarmLayer() {
  const enabled = useAppStore(
    (s) =>
      Boolean(s.settings.agentPresence?.enabled) &&
      s.settings.agentPresence?.style === 'robot-swarm'
  );
  const agent = useAppStore((s) => s.agentStatus.agent);
  const currentTurnId = useAppStore((s) => s.currentTurnId);
  const isTerminalRunning = useAppStore((s) => s.agentStatus.status === 'running');
  const activeKey = useAppStore((s) => {
    if (!s.settings.agentPresence?.enabled || s.settings.agentPresence?.style !== 'robot-swarm') {
      return '';
    }
    const items: string[] = [];
    for (const tab of s.tabs) {
      if (tab.animationQueue.length > 0 || tab.liveSpotlight) {
        const tool: MiniBotTool = tab.mode === 'read' && !tab.liveSpotlight ? 'lens' : 'wrench';
        items.push(`${tab.id}\t${tool}`);
      }
    }
    return items.join('\n');
  });
  const latestCmdId = useAppStore((s) => {
    if (!s.settings.agentPresence?.enabled || s.settings.agentPresence?.style !== 'robot-swarm') {
      return '';
    }
    for (let i = s.terminalLines.length - 1; i >= 0; i -= 1) {
      if (s.terminalLines[i]!.stream === 'cmd') return s.terminalLines[i]!.id;
    }
    return '';
  });

  const [flights, setFlights] = useState<ActiveFlight[]>([]);
  // Strict 1-bot-per-pane registry: stays parked on touched files until a NEW turn starts
  const activeBotsRef = useRef<Map<string, MiniBotTool>>(new Map());
  const terminalActiveRef = useRef(false);
  const prevCmdIdRef = useRef<string | null>(null);
  const prevTurnIdRef = useRef<number>(currentTurnId);
  const seqRef = useRef(0);

  const enqueueFlight = (
    fromRect: DOMRect,
    toRect: DOMRect,
    tool: MiniBotTool,
    returning: boolean
  ) => {
    const prefersReduced =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) return;

    seqRef.current += 1;
    const id = `flt_${seqRef.current}`;
    const fromX = fromRect.left + fromRect.width / 2 - 12;
    const fromY = fromRect.top + fromRect.height / 2 - 12;
    const toX = toRect.left + Math.min(toRect.width * 0.65, toRect.width - 28);
    const toY = toRect.top + Math.min(48, toRect.height * 0.35);

    setFlights((prev) => [
      ...prev.slice(-8),
      { id, agent, tool, fromX, fromY, toX, toY, returning },
    ]);
  };

  useEffect(() => {
    if (!enabled) {
      activeBotsRef.current.clear();
      terminalActiveRef.current = false;
      setFlights([]);
      return;
    }

    const motherEl = document.querySelector<HTMLElement>('[data-mother-robot-anchor="true"]');
    const motherRect = motherEl?.getBoundingClientRect();
    if (!motherRect) return;

    // When a NEW agent turn starts, fly ALL previously parked mini bots back to the Mother Robot!
    if (currentTurnId !== prevTurnIdRef.current) {
      prevTurnIdRef.current = currentTurnId;
      for (const [tabId, tool] of [...activeBotsRef.current.entries()]) {
        const paneEl = document.querySelector<HTMLElement>(
          `[data-pane-id="${CSS.escape(tabId)}"]`
        );
        if (paneEl) {
          enqueueFlight(paneEl.getBoundingClientRect(), motherRect, tool, true);
        }
      }
      activeBotsRef.current.clear();
    }

    const currentMap = new Map<string, MiniBotTool>();
    if (activeKey) {
      for (const row of activeKey.split('\n')) {
        const [id, tool] = row.split('\t');
        if (id) currentMap.set(id, (tool as MiniBotTool) || 'wrench');
      }
    }

    // Launch ONLY if this pane does NOT already have a mini bot parked/dispatched in this turn
    for (const [tabId, tool] of currentMap.entries()) {
      if (!activeBotsRef.current.has(tabId)) {
        activeBotsRef.current.set(tabId, tool);
        const paneEl = document.querySelector<HTMLElement>(`[data-pane-id="${CSS.escape(tabId)}"]`);
        if (paneEl) {
          enqueueFlight(motherRect, paneEl.getBoundingClientRect(), tool, false);
        }
      }
    }
  }, [enabled, activeKey, agent, currentTurnId]);

  // Dedicated 1 terminal bot dispatched on command run / new cmd line
  useEffect(() => {
    if (!enabled) return;
    const isNewCmd = Boolean(latestCmdId && prevCmdIdRef.current !== null && latestCmdId !== prevCmdIdRef.current);
    prevCmdIdRef.current = latestCmdId || null;

    if ((isNewCmd || isTerminalRunning) && !terminalActiveRef.current) {
      const motherEl = document.querySelector<HTMLElement>('[data-mother-robot-anchor="true"]');
      const termEl = document.querySelector<HTMLElement>('[data-terminal-pane="true"]');
      if (motherEl && termEl) {
        terminalActiveRef.current = true;
        enqueueFlight(motherEl.getBoundingClientRect(), termEl.getBoundingClientRect(), 'terminal', false);
        if (!isTerminalRunning) {
          const timer = setTimeout(() => {
            terminalActiveRef.current = false;
            const curMother = document
              .querySelector<HTMLElement>('[data-mother-robot-anchor="true"]')
              ?.getBoundingClientRect();
            const curTerm = document
              .querySelector<HTMLElement>('[data-terminal-pane="true"]')
              ?.getBoundingClientRect();
            if (curMother && curTerm) {
              enqueueFlight(curTerm, curMother, 'terminal', true);
            }
          }, 950);
          return () => clearTimeout(timer);
        }
      }
    } else if (!isTerminalRunning && terminalActiveRef.current) {
      const timer = setTimeout(() => {
        terminalActiveRef.current = false;
        const curMother = document
          .querySelector<HTMLElement>('[data-mother-robot-anchor="true"]')
          ?.getBoundingClientRect();
        const curTerm = document
          .querySelector<HTMLElement>('[data-terminal-pane="true"]')
          ?.getBoundingClientRect();
        if (curMother && curTerm) {
          enqueueFlight(curTerm, curMother, 'terminal', true);
        }
      }, 450);
      return () => clearTimeout(timer);
    }
    return undefined;
  }, [enabled, latestCmdId, isTerminalRunning, agent]);

  if (!enabled || flights.length === 0) return null;

  return (
    <>
      {flights.map((f) => (
        <FlightRunner
          key={f.id}
          flight={f}
          onDone={(doneId) => {
            setFlights((prev) => prev.filter((item) => item.id !== doneId));
          }}
        />
      ))}
    </>
  );
}
