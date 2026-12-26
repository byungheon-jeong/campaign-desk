/**
 * One symbol for a formation, used on every map: a counter whose size, frame and pips say how big it is,
 * and whose mark says what arm it is. Drawn centred on 0,0 in map units; colour comes from --c.
 *
 *   army        large, double frame, XXXX
 *   corps       XXX
 *   division    XX
 *   brigade     X
 *   detachment  small, one stroke
 *   garrison    battlemented top
 *   irregulars  a lozenge
 */
import type { Branch, Echelon } from "@desk/contracts";

export type IconState = "solid" | "likely" | "ghost";

const SIZE: Record<Echelon, { w: number; h: number }> = {
  army: { w: 6.6, h: 4.2 }, corps: { w: 5.4, h: 3.5 }, division: { w: 4.8, h: 3.1 }, brigade: { w: 4.2, h: 2.8 },
  detachment: { w: 3.2, h: 2.2 }, garrison: { w: 4.4, h: 2.9 }, irregulars: { w: 4.2, h: 3 },
};
const PIPS: Partial<Record<Echelon, string>> = { army: "XXXX", corps: "XXX", division: "XX", brigade: "X", detachment: "I" };

export const ECHELON_WORDS: Record<Echelon, string> = {
  army: "Army", corps: "Corps", division: "Division", brigade: "Brigade", detachment: "Detachment or patrol", garrison: "Garrison", irregulars: "Irregulars",
};
export const ECHELONS: Echelon[] = ["army", "corps", "division", "brigade", "detachment", "garrison", "irregulars"];

/** Width and height of the counter itself (pips sit above it), times `scale`. */
export function iconSize(echelon: Echelon, scale = 1): { w: number; h: number; top: number } {
  const s = SIZE[echelon];
  return { w: s.w * scale, h: s.h * scale, top: (s.h / 2 + (PIPS[echelon] ? 1.5 : echelon === "garrison" ? 0.7 : 0)) * scale };
}

interface Props { echelon: Echelon; branch?: Branch; state?: IconState; scale?: number; hatchFill?: string; many?: boolean; className?: string }

export function UnitIcon({ echelon, branch = "infantry", state = "solid", scale = 1, hatchFill, many, className = "" }: Props) {
  const { w, h } = SIZE[echelon];
  const x = -w / 2, y = -h / 2;
  const pips = PIPS[echelon];
  const body =
    echelon === "irregulars" ? <path className="ui-body" d={`M 0 ${y} L ${w / 2} 0 L 0 ${-y} L ${x} 0 Z`} style={state === "likely" && hatchFill ? { fill: hatchFill } : undefined} />
    : <rect className="ui-body" x={x} y={y} width={w} height={h} rx={0.45} style={state === "likely" && hatchFill ? { fill: hatchFill } : undefined} />;
  const i = 0.5; // inset of the mark from the frame
  return (
    <g className={`ui ui-${echelon} ui-${state} ${className}`} transform={scale !== 1 ? `scale(${scale})` : undefined}>
      {many && <rect className="ui-back" x={x + 0.8} y={y - 0.8} width={w} height={h} rx={0.45} />}
      {state === "likely" && (echelon === "irregulars" ? <path className="ui-under" d={`M 0 ${y} L ${w / 2} 0 L 0 ${-y} L ${x} 0 Z`} /> : <rect className="ui-under" x={x} y={y} width={w} height={h} rx={0.45} />)}
      {body}
      {echelon === "army" && <rect className="ui-inner" x={x + 0.55} y={y + 0.55} width={w - 1.1} height={h - 1.1} rx={0.25} />}
      {state !== "ghost" && echelon !== "irregulars" && (
        <g className="ui-mark">
          {(branch === "infantry" || branch === "mixed") && <path d={`M ${x + i} ${y + i} L ${-x - i} ${-y - i} M ${x + i} ${-y - i} L ${-x - i} ${y + i}`} />}
          {branch === "cavalry" && <path d={`M ${x + i} ${-y - i} L ${-x - i} ${y + i}`} />}
          {branch === "mixed" && <circle className="ui-dot" r={0.45} cy={-y - 0.95} />}
          {branch === "artillery" && <circle className="ui-dot" r={0.75} />}
        </g>
      )}
      {state !== "ghost" && echelon === "irregulars" && <path className="ui-mark" d={`M ${x * 0.45} ${-y * 0.45} L ${-x * 0.45} ${y * 0.45}`} />}
      {state === "ghost" && <text className="ui-q" y={h * 0.3} textAnchor="middle" style={{ fontSize: `${h * 0.85}px` }}>?</text>}
      {echelon === "garrison" && <path className="ui-top" d={`M ${x} ${y} v -0.8 h ${w / 5} v 0.8 h ${w / 5} v -0.8 h ${w / 5} v 0.8 h ${w / 5} v -0.8 h ${w / 5} v 0.8`} />}
      {pips && <text className="ui-pips" y={y - 0.35} textAnchor="middle">{pips}</text>}
    </g>
  );
}
