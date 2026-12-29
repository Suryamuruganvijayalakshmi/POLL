/* eslint-disable */
// Delivered by Originkit Â· stack: nextjs
"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { AnimatePresence, MotionConfig, motion, useMotionValue, useSpring, useTransform } from "framer-motion";

import ClayRobot from "@/components/originkit/ui/hero-86/clay-robot";
import { funnel, geist } from "@/components/originkit/ui/hero-86/fonts";

// A soft in-out for the wordmark roll: letters ease off the line and settle onto it.
const ROLL = [0.65, 0, 0.25, 1] as const;
// One spring for every UI transition, so panels, lines and buttons all move with the same feel.
const FLUID = { type: "spring" as const, bounce: 0, duration: 0.8 };
const SOFT = { type: "spring" as const, bounce: 0.12, duration: 0.9 };

type Line = { who: "them" | "errand"; text: string };
type Chore = { ask: string; company: string; result: string; lines: Line[] };

const CHORES: Chore[] = [
  {
    ask: "Cancel my gym membership",
    company: "Ironclad Fitness",
    result: "Membership cancelled, no exit fee",
    lines: [
      { who: "them", text: "Ironclad Fitness, this is Dana." },
      { who: "errand", text: "Hi Dana, I'm calling for Sam Rivera to cancel membership 40-2281." },
      { who: "them", text: "I can offer three months at half price instead?" },
      { who: "errand", text: "Thanks, but Sam would like it cancelled today, with no exit fee." },
      { who: "them", text: "Done. Cancelled, and the fee is waived." },
    ],
  },
  {
    ask: "Get my flight refund",
    company: "Northline Air",
    result: "â¬250 refund approved",
    lines: [
      { who: "them", text: "Northline customer care, Marco speaking." },
      { who: "errand", text: "Hi Marco, NL 418 on the 12th landed 4 hours late. I'm claiming the â¬250." },
      { who: "them", text: "I can offer a travel voucher." },
      { who: "errand", text: "The regulation covers a cash refund, so a refund please." },
      { who: "them", text: "Approved. â¬250, back in 5 working days." },
    ],
  },
  {
    ask: "Dispute a double charge",
    company: "Harbor Bank",
    result: "$84.20 back on your card",
    lines: [
      { who: "them", text: "Harbor Bank, this is Priya." },
      { who: "errand", text: "Hi Priya, card ending 0912 was charged $84.20 twice on Monday." },
      { who: "them", text: "Let me check with the merchant." },
      { who: "errand", text: "Happy to hold. The second charge has the same reference." },
      { who: "them", text: "Confirmed duplicate. $84.20 is back on the card." },
    ],
  },
];

type Phase = "idle" | "dialing" | "hold" | "talking" | "done";

// One task plays in about 8 seconds. Hold time runs fast: one real second is 82 seconds of
// someone else's hold music, so the timer still reaches about three minutes.
const DIAL_FOR = 900;
const HOLD_RATE = 82;
const HOLD_FOR = 2200;
const LINE_EVERY = 950;
// Typing dots show this long before each line lands.
const TYPING_FOR = 450;

// The wordmark tells the call as it happens, each status in its own print colour: black for the
// brand, Klein blue while dialing out, signal orange while waiting, ultraviolet for the live
// conversation, green once it's resolved. Sizes keep each word filling the frame's width.
const WORDS: Record<Phase, { word: string; size: number; color: string; label: string }> = {
  idle: { word: "ERRAND", size: 22.8, color: "#000000", label: "" },
  dialing: { word: "CALLING", size: 19.2, color: "#1636FF", label: "Dialing" },
  hold: { word: "ON HOLD", size: 20.2, color: "#FF5A1F", label: "On hold" },
  talking: { word: "TALKING", size: 19.2, color: "#7B2FFF", label: "Talking" },
  done: { word: "DONE.", size: 26, color: "#00A86B", label: "Resolved" },
};
const STEPS: Phase[] = ["dialing", "hold", "talking", "done"];

const pad = (n: number) => String(n).padStart(2, "0");
const clock = (s: number) => `${pad(Math.floor(s / 60))}:${pad(Math.floor(s % 60))}`;

// Errand, an AI that calls customer support for you and waits on hold. A brutalist hero: the
// wordmark set huge across a pale studio, and the robot (Clay Robot, drawn over a transparent
// backdrop) standing in front of it. Hand it a chore and it hops, walks to the live call, listens
// through the hold and the conversation, and waves when it's done.
export default function ErrandHero() {
  const [text, setText] = useState("");
  const [chore, setChore] = useState<Chore | null>(null);
  const [phase, setPhase] = useState<Phase>("idle");
  const [held, setHeld] = useState(0);
  const [shown, setShown] = useState(0);
  const [writing, setWriting] = useState(-1);
  const [hopKey, setHopKey] = useState(0);
  const [waveKey, setWaveKey] = useState(0);
  const [typing, setTyping] = useState(false);
  const [narrow, setNarrow] = useState(false);
  const timers = useRef<number[]>([]);
  // The first word plays the slower page-load entrance; later words roll at call pace.
  const [rolled, setRolled] = useState(false);

  // The wordmark sits on the back wall: it drifts a little against the cursor, so the robot reads
  // as standing well in front of it.
  const px = useMotionValue(0);
  const py = useMotionValue(0);
  const sx = useSpring(px, { stiffness: 38, damping: 18, mass: 1.2 });
  const sy = useSpring(py, { stiffness: 38, damping: 18, mass: 1.2 });
  const wallX = useTransform(sx, (v) => v * -22);
  const wallY = useTransform(sy, (v) => v * -10);

  useEffect(() => () => timers.current.forEach(clearTimeout), []);

  useEffect(() => {
    const move = (e: PointerEvent) => {
      px.set(e.clientX / window.innerWidth - 0.5);
      py.set(e.clientY / window.innerHeight - 0.5);
    };
    window.addEventListener("pointermove", move, { passive: true });
    return () => window.removeEventListener("pointermove", move);
  }, [px, py]);

  useEffect(() => {
    const mq = window.matchMedia("(max-width: 760px)");
    const sync = () => setNarrow(mq.matches);
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);

  useEffect(() => {
    if (phase !== "hold") return;
    const start = performance.now();
    const id = setInterval(() => setHeld(((performance.now() - start) / 1000) * HOLD_RATE), 80);
    return () => clearInterval(id);
  }, [phase]);

  function run(c: Chore) {
    timers.current.forEach(clearTimeout);
    const at = (ms: number, fn: () => void) => timers.current.push(window.setTimeout(fn, ms));
    setChore(c);
    setText(c.ask);
    setHeld(0);
    setShown(0);
    setWriting(-1);
    setPhase("dialing");
    setRolled(true);
    setHopKey((k) => k + 1);
    const talk = DIAL_FOR + HOLD_FOR;
    at(DIAL_FOR, () => setPhase("hold"));
    at(talk, () => setPhase("talking"));
    c.lines.forEach((_, i) => {
      const lands = talk + 200 + TYPING_FOR + i * LINE_EVERY;
      at(lands - TYPING_FOR, () => setWriting(i));
      at(lands, () => {
        setShown(i + 1);
        setWriting(-1);
      });
    });
    const end = talk + 550 + TYPING_FOR + (c.lines.length - 1) * LINE_EVERY;
    at(end, () => {
      setPhase("done");
      setWaveKey((k) => k + 1);
    });
    at(end + 1300, () => setHopKey((k) => k + 1));
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    const ask = text.trim();
    if (!ask || busy) return;
    const preset = CHORES.find((c) => c.ask.toLowerCase() === ask.toLowerCase());
    run(
      preset ?? {
        ask,
        company: "Customer support",
        result: "Sorted",
        lines: [
          { who: "them", text: "Thanks for calling, how can I help?" },
          { who: "errand", text: `Hi, I'm calling on behalf of my user: ${ask.toLowerCase()}.` },
          { who: "them", text: "Let me take care of that for you." },
          { who: "them", text: "All sorted. A confirmation is on its way." },
        ],
      },
    );
  }

  function reset() {
    timers.current.forEach(clearTimeout);
    setPhase("idle");
    setChore(null);
    setText("");
  }

  const busy = phase === "dialing" || phase === "hold" || phase === "talking";
  const onCall = phase !== "idle";
  const tone = WORDS[phase].color;
  const step = STEPS.indexOf(phase);

  return (
    <MotionConfig reducedMotion="user" transition={FLUID}>
      <div className={`er ${funnel.variable} ${geist.variable}`} data-call={onCall}>
        <motion.h1 className="er-word" aria-label={`Errand: ${WORDS[phase].word.toLowerCase()}`} style={{ x: wallX, y: wallY }}>
          {/* Each word is its own layer: the old one rolls up and out while the new one rolls in
              beneath it, letter by letter. Only transforms move, so nothing reflows mid-roll. */}
          <AnimatePresence initial>
            <motion.span
              key={phase}
              className="er-layer"
              style={{ fontSize: `${WORDS[phase].size}vw`, color: WORDS[phase].color }}
              initial="below"
              animate="shown"
              exit="above"
            >
              {WORDS[phase].word.split("").map((ch, i, all) => (
                <span key={i} className="er-clip" data-space={ch === " " || undefined}>
                  <motion.span
                    variants={{
                      below: { y: "108%" },
                      shown: {
                        y: "0%",
                        transition: { duration: rolled ? 0.85 : 1.3, delay: (rolled ? 0.1 : 0.2) + i * 0.04, ease: ROLL },
                      },
                      above: { y: "-108%", transition: { duration: 0.65, delay: (all.length - 1 - i) * 0.025, ease: ROLL } },
                    }}
                  >
                    {ch === " " ? "\u00A0" : ch}
                  </motion.span>
                </span>
              ))}
            </motion.span>
          </AnimatePresence>
        </motion.h1>

        <div className="er-grain" aria-hidden />

        <div className="er-stage" aria-hidden>
          <ClayRobot
            clear
            neutral
            background={{ top: "#E9E8E4", bottom: "#DCDAD5", shadow: "#56524B", shadowDepth: 55 }}
            colors={{ clay: "#F4F2EE", visor: "#0B0B0D", eyes: "#FFFFFF" }}
            scale={narrow ? 150 : 92}
            placement={narrow ? { x: 0, y: 6, angle: 0, tilt: 0 } : { x: 0, y: -5, angle: 0, tilt: 0 }}
            animate
            delay={0.9}
            response={{ hop: 6, track: "page", headTurn: 7, eyeTravel: 7, followSpeed: 6 }}
            walkSpeed={6}
            glance={6}
            advanced={{ eyeGlow: 0.5, sunAngle: 105, occlusion: 1, skyStrength: 0.95, sunStrength: 1.3, sunElevation: 28, gradientCurve: 1.3, cameraDistance: 30, shadowSoftness: 8 }}
            hopKey={hopKey}
            waveKey={waveKey}
            standAt={onCall && !narrow ? 0.44 : null}
            lookAt={
              onCall && phase !== "done" && !narrow ? { u: 0.15, v: 0.82 } : typing ? { u: 0.5, v: 0.95 } : null
            }
            style={{ aspectRatio: "auto" }}
          />
        </div>

        <motion.header
          className="er-nav"
          initial={{ opacity: 0, y: -8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ ...SOFT, delay: 0.1 }}
        >
          <nav>
            <a href="#">How it works</a>
            <a href="#">Pricing</a>
            <a href="#">Teams</a>
          </nav>
          <a className="er-mark" href="#" aria-label="Errand home"><i /><i /></a>
          <nav className="er-nav-end">
            <a href="#">Log in</a>
            <a href="#">Get early access</a>
          </nav>
        </motion.header>

        <AnimatePresence mode="wait" initial={false}>
          {!onCall ? (
            <motion.p
              key="label"
              className="er-label"
              initial={{ opacity: 0, y: 14, filter: "blur(6px)" }}
              animate={{ opacity: 1, y: 0, filter: "blur(0px)", transition: { ...SOFT, delay: 1.5 } }}
              exit={{ opacity: 0, y: -10, filter: "blur(6px)", transition: FLUID }}
            >
              An AI that calls
              <br />
              customer support
              <br />
              so you never
              <br />
              hear the hold music
            </motion.p>
          ) : (
            chore && (
              <motion.aside
                key="call"
                className="er-call"
                data-phase={phase}
                initial={{ opacity: 0, y: 28, scale: 0.96, filter: "blur(10px)" }}
                animate={{ opacity: 1, y: 0, scale: 1, filter: "blur(0px)" }}
                exit={{ opacity: 0, y: 18, scale: 0.97, filter: "blur(10px)" }}
                transition={SOFT}
                aria-live="polite"
              >
                <header className="er-ch">
                  <div className="er-status">
                    <span className="er-pulse" style={{ color: tone }}>
                      <motion.i
                        animate={phase === "done" ? { scale: 1, opacity: 0 } : { scale: [1, 2.6], opacity: [0.55, 0] }}
                        transition={phase === "done" ? FLUID : { duration: 1.6, repeat: Infinity, ease: "easeOut" }}
                      />
                      <motion.b animate={{ backgroundColor: tone }} />
                    </span>
                    <AnimatePresence mode="popLayout" initial={false}>
                      <motion.span
                        key={phase}
                        animate={{ opacity: 1, y: 0, filter: "blur(0px)", color: tone }}
                        initial={{ opacity: 0, y: 8, filter: "blur(4px)" }}
                        exit={{ opacity: 0, y: -8, filter: "blur(4px)" }}
                      >
                        {WORDS[phase].label}
                      </motion.span>
                    </AnimatePresence>
                  </div>
                  <b className="er-timer">{phase === "dialing" ? "00:00" : clock(held)}</b>
                </header>

                <div className="er-who">
                  <p>{chore.company}</p>
                  <span>{chore.ask}</span>
                </div>

                {/* One thin progress line across the call's four stages. */}
                <div className="er-track" aria-hidden>
                  <motion.i initial={{ scaleX: 0 }} animate={{ scaleX: (step + 1) / STEPS.length, backgroundColor: tone }} transition={SOFT} />
                </div>

                <motion.div
                  className="er-wave"
                  aria-hidden
                  initial={false}
                  animate={phase === "done" ? { height: 0, opacity: 0, marginTop: 0 } : { height: 26, opacity: 1, marginTop: 18 }}
                  transition={SOFT}
                >
                  {Array.from({ length: 52 }, (_, i) => (
                    <motion.i
                      key={i}
                      initial={{ scaleY: 0.12 }}
                      animate={
                        phase === "hold" || phase === "talking"
                          ? { scaleY: [0.12, 0.3 + ((i * 37) % 70) / 100, 0.18, 0.25 + ((i * 53) % 75) / 100, 0.12], backgroundColor: tone }
                          : { scaleY: 0.12, backgroundColor: "rgba(255,255,255,0.25)" }
                      }
                      transition={
                        phase === "hold" || phase === "talking"
                          ? {
                              scaleY: { duration: phase === "talking" ? 0.85 : 1.8, repeat: Infinity, repeatType: "mirror", delay: (i % 11) * 0.06, ease: "easeInOut" },
                              backgroundColor: FLUID,
                            }
                          : FLUID
                      }
                    />
                  ))}
                </motion.div>

                {/* Live captions: the newest line is large and bright; earlier ones step back, smaller
                    and dimmer, and fall away. Only transforms and opacity animate. */}
                <ol className="er-cap">
                  {(() => {
                    const all = [
                      { key: "dial", who: "note", text: `Calling ${chore.company}` },
                      ...(phase !== "dialing" ? [{ key: "hold", who: "note", text: "Errand is holding. You\u2019re free to go." }] : []),
                      ...chore.lines.slice(0, shown).map((l, i) => ({ key: `l${i}`, who: l.who as string, text: l.text })),
                    ];
                    const recent = all.slice(-3);
                    return recent.map((l, i) => {
                      const age = recent.length - 1 - i + (writing >= 0 ? 1 : 0);
                      return (
                        <motion.li
                          key={l.key}
                          layout="position"
                          data-who={l.who}
                          initial={{ opacity: 0, y: 20, filter: "blur(6px)" }}
                          animate={{ opacity: age === 0 ? 1 : age === 1 ? 0.42 : 0.16, y: 0, scale: age === 0 ? 1 : 0.92, filter: "blur(0px)" }}
                          transition={SOFT}
                        >
                          {l.who !== "note" && (
                            <span style={{ color: l.who === "errand" ? tone : undefined }}>{l.who === "errand" ? "Errand" : chore.company}</span>
                          )}
                          {l.text}
                        </motion.li>
                      );
                    });
                  })()}
                  <AnimatePresence>
                    {writing >= 0 && (
                      <motion.li
                        key={`w${writing}`}
                        layout="position"
                        className="er-typing"
                        initial={{ opacity: 0, y: 14 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, transition: { duration: 0.1 } }}
                        aria-hidden
                      >
                        <span style={{ color: chore.lines[writing].who === "errand" ? tone : undefined }}>
                          {chore.lines[writing].who === "errand" ? "Errand" : chore.company}
                          <em>
                            {[0, 1, 2].map((d) => (
                              <motion.i
                                key={d}
                                animate={{ opacity: [0.2, 1, 0.2], y: [0, -2, 0] }}
                                transition={{ duration: 0.8, repeat: Infinity, delay: d * 0.14, ease: "easeInOut" }}
                              />
                            ))}
                          </em>
                        </span>
                      </motion.li>
                    )}
                  </AnimatePresence>
                </ol>

                <AnimatePresence>
                  {phase === "done" && (
                    <motion.div
                      className="er-result"
                      initial={{ opacity: 0, height: 0 }}
                      animate={{ opacity: 1, height: "auto" }}
                      transition={{ ...SOFT, delay: 0.1 }}
                    >
                      <div className="er-result-in">
                        <motion.span
                          className="er-check"
                          style={{ color: WORDS.done.color }}
                          initial={{ scale: 0.4, opacity: 0 }}
                          animate={{ scale: 1, opacity: 1 }}
                          transition={{ type: "spring", bounce: 0.4, duration: 0.7, delay: 0.25 }}
                        >
                          <svg viewBox="0 0 24 24" aria-hidden>
                            <motion.circle cx="12" cy="12" r="10.5" initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 0.6, delay: 0.3, ease: "easeOut" }} />
                            <motion.path d="M7.5 12.4l3 3 6-6.4" initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 0.4, delay: 0.75, ease: "easeOut" }} />
                          </svg>
                        </motion.span>
                        <div>
                          <strong>{chore.result}</strong>
                          <span>Confirmation texted to you</span>
                        </div>
                      </div>
                      <motion.button className="er-new" onClick={reset} whileTap={{ scale: 0.96 }} transition={SOFT}>
                        New errand
                      </motion.button>
                    </motion.div>
                  )}
                </AnimatePresence>
              </motion.aside>
            )
          )}
        </AnimatePresence>

        <motion.div
          className="er-pitch"
          initial={{ opacity: 0, y: 20, filter: "blur(8px)" }}
          animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
          transition={{ ...SOFT, delay: 1.3 }}
        >
          <h2>
            Let the robot
            <br />
            wait on hold.
          </h2>
          <form className="er-bar" onSubmit={submit}>
            <label>
              <span className="er-sr">What should Errand handle?</span>
              <input
                value={text}
                onChange={(e) => setText(e.target.value)}
                onFocus={() => setTyping(true)}
                onBlur={() => setTyping(false)}
                placeholder="What should Errand handle?"
                disabled={busy}
              />
            </label>
            <motion.button type="submit" disabled={busy || !text.trim()} whileTap={{ scale: 0.95 }} transition={SOFT}>
              {busy ? "On it" : "Send"}
            </motion.button>
          </form>
          <div className="er-chips">
            {CHORES.map((c) => (
              <button key={c.ask} type="button" disabled={busy} onClick={() => run(c)}>
                {c.ask}
              </button>
            ))}
          </div>
        </motion.div>
      </div>
    </MotionConfig>
  );
}
