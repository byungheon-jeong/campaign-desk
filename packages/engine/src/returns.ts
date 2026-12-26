/**
 * "Returns": how the engine remembers what the character last knew of his own detached units.
 *
 * The World has one slot for true figures per unit and no slot for "figures as he last knew them".
 * The only legitimate channel to the view is a belief, so when one of his units is out of his sight
 * the engine writes a belief in a fixed plain-English form and reads the figures back from it.
 * The view never reads the true record of a unit that has such a return.
 */
import type { Arm, Belief, Component, Posture, Unit } from "@desk/contracts";
import { Posture as PostureSchema, Arm as ArmSchema } from "@desk/contracts";

export type Snapshot = {
  composition: Component[];
  placeId: string;
  positionNote?: string;
  posture: Posture;
  fatigue: number;
  ammoPct: number;
  foodDays: number;
  asOf: string;
};

export const RETURN_PREFIX = "return:";
export const RETURN_SOURCE = "last return";

export function snapshotOf(u: Unit, asOf: string): Snapshot {
  return {
    composition: u.composition.map((c) => ({ arm: c.arm, men: c.men, guns: c.guns ?? 0 })),
    placeId: u.placeId,
    ...(u.positionNote !== undefined ? { positionNote: u.positionNote } : {}),
    posture: u.posture,
    fatigue: u.fatigue ?? 0,
    ammoPct: u.ammoPct ?? 100,
    foodDays: u.foodDays ?? 3,
    asOf,
  };
}

const ARM_WORD: Record<Arm, string> = { rifles: "rifles", infantry: "infantry", horse: "horse", lancers: "lancers", gunners: "gunners", staff: "staff", mixed: "men" };
const WORD_ARM: Record<string, Arm> = Object.fromEntries(Object.entries(ARM_WORD).map(([a, w]) => [w, a as Arm]));

const commas = (n: number) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ",");

/** "430 rifles, 590 horse, 4 guns" */
export function describeComposition(comp: Component[]): string {
  const byArm = new Map<Arm, number>();
  let guns = 0;
  for (const c of comp) {
    byArm.set(c.arm, (byArm.get(c.arm) ?? 0) + c.men);
    guns += c.guns ?? 0;
  }
  const out: string[] = [];
  for (const [arm, men] of byArm) if (men > 0) out.push(`${commas(men)} ${ARM_WORD[arm]}`);
  if (guns > 0) out.push(`${guns} gun${guns === 1 ? "" : "s"}`);
  return out.length ? out.join(", ") : "no men";
}

export function formatReturn(name: string, s: Snapshot): string {
  const comps = s.composition
    .filter((c) => c.men > 0 || (c.guns ?? 0) > 0)
    .map((c) => `${c.men} ${ARM_WORD[c.arm]}${(c.guns ?? 0) > 0 ? ` with ${c.guns} guns` : ""}`)
    .join("; ");
  const note = s.positionNote ? ` Position: ${s.positionNote}` : "";
  return `Last return for ${name}: ${comps || "no men"}. Posture ${s.posture}; fatigue ${s.fatigue}; ammunition ${s.ammoPct}%; food ${s.foodDays} days.${note}`;
}

const RETURN_RE = /^Last return for [\s\S]*?: ((?:\d+ [a-z]+(?: with \d+ guns)?(?:; )?)+|no men)\. Posture ([a-z]+); fatigue (\d+); ammunition (\d+(?:\.\d+)?)%; food (\d+(?:\.\d+)?) days\.(?: Position: ([\s\S]*))?$/;

/** Reads a return back. Undefined when the belief is not one of the engine's returns. */
export function parseReturn(b: Belief): Snapshot | undefined {
  if (!b.id.startsWith(RETURN_PREFIX) || !b.placeId) return undefined;
  const m = RETURN_RE.exec(b.statement);
  if (!m) return undefined;
  const composition: Component[] = [];
  if (m[1] !== "no men") {
    for (const seg of m[1]!.split("; ")) {
      const sm = /^(\d+) ([a-z]+)(?: with (\d+) guns)?$/.exec(seg);
      if (!sm) return undefined;
      const arm = WORD_ARM[sm[2]!];
      if (!arm || !ArmSchema.safeParse(arm).success) return undefined;
      composition.push({ arm, men: Number(sm[1]), guns: sm[3] ? Number(sm[3]) : 0 });
    }
  }
  const posture = PostureSchema.safeParse(m[2]);
  if (!posture.success) return undefined;
  return {
    composition,
    placeId: b.placeId,
    ...(m[6] ? { positionNote: m[6] } : {}),
    posture: posture.data,
    fatigue: Number(m[3]),
    ammoPct: Number(m[4]),
    foodDays: Number(m[5]),
    asOf: b.observedAt,
  };
}

export const sumMen = (comp: Component[]) => comp.reduce((n, c) => n + c.men, 0);
export const sumGuns = (comp: Component[]) => comp.reduce((n, c) => n + (c.guns ?? 0), 0);
export { commas };
