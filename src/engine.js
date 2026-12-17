/* ===== Speed engine (pure) — Pokémon Champions Regulation M-D =====
 * Speed = floor((Base + 20 + SP) × alignMult), SP 0..32, align ∈ {-1,0,+1} → ×0.9/×1.0/×1.1
 * Then the stage (floored), then ability, item, tailwind and paralysis chained into ONE multiplier
 * that is applied once, rounding half down (101 × 1.5 × 1.5 = 227, not 226).
 */
const Engine = (() => {
  const DEFAULT_SPEC = Object.freeze({
    sp: 0, align: 0, stage: 0, item: 'none', abil: 'auto', tailwind: false, para: false, priority: 0, side: null
  });
  const ITEMS = { none: 1, scarf: 1.5, ironball: 0.5 };
  const ITEM_LABEL = { none: '—', scarf: 'Choice Scarf', ironball: 'Iron Ball' };
  const STAGE_MULT = s => (s >= 0 ? (2 + s) / 2 : 2 / (2 - s));
  const ALIGN_MULT = a => (a > 0 ? 1.1 : a < 0 ? 0.9 : 1);
  // Game arithmetic: multipliers are integers over 4096, so there is no floating-point error.
  const chain = (m, mult) => (m * Math.trunc(mult * 4096) + 2048) >> 12;
  const applyChain = (v, m) => Math.floor((v * m + 2047) / 4096);
  const clampSp = v => Math.max(0, Math.min(32, v | 0));

  function merge(...layers) {
    const out = { ...DEFAULT_SPEC };
    for (const l of layers) if (l) for (const k in l) if (l[k] !== undefined && l[k] !== null && k in DEFAULT_SPEC) out[k] = l[k];
    return out;
  }
  function baseSpeed(base, sp, align) {
    return Math.floor((base + 20 + clampSp(sp)) * ALIGN_MULT(align) + 1e-9);
  }
  /** Which speed ability (if any) is active for this entity/spec/field. Returns {slug,mult}|null */
  function activeAbility(entity, spec, field, ABILITIES) {
    if (spec.abil === 'off') return null;
    for (const slug of entity.abil || []) {
      const a = ABILITIES[slug]; if (!a) continue;
      if (spec.abil === 'on' || spec.abil === slug) return { slug, mult: a.mult };
      if (spec.abil !== 'auto') continue;
      if (slug === 'quick-feet' && spec.para) return { slug, mult: a.mult };
      if (a.cond && field && condMet(a.cond, field)) return { slug, mult: a.mult };
    }
    return null;
  }
  function condMet(cond, field) {
    if (cond === 'eterrain') return !!field.eterrain;
    return field.weather === cond;
  }
  function tailwindOn(spec, field) {
    if (spec.tailwind) return true;
    return !!(spec.side && field && field.tailwind && field.tailwind[spec.side]);
  }
  /** Full breakdown for a resolved spec */
  function compute(entity, spec, field, ABILITIES) {
    const steps = [];
    let v = baseSpeed(entity.spe, spec.sp, spec.align);
    steps.push({ label: `Base ${entity.spe}+20+${clampSp(spec.sp)} SP ×${ALIGN_MULT(spec.align)}`, value: v });
    if (spec.stage) { v = Math.floor(v * STAGE_MULT(spec.stage) + 1e-9); steps.push({ label: `Stage ${spec.stage > 0 ? '+' : ''}${spec.stage}`, value: v }); }
    const staged = v;
    let m = 4096;
    // Each step shows the running result; the last one is the exact final Speed.
    const modify = (mult, label) => { m = chain(m, mult); v = applyChain(staged, m); steps.push({ label: `${label} ×${mult}`, value: v }); };
    const ab = activeAbility(entity, spec, field, ABILITIES);
    if (ab) modify(ab.mult, ABILITIES[ab.slug].name);
    const im = entity.mega ? 1 : ITEMS[spec.item] ?? 1;
    if (entity.mega && spec.item !== 'none') steps.push({ label: 'Mega Stone required; other held-item modifiers do not apply', value: v });
    if (im !== 1) modify(im, ITEM_LABEL[spec.item]);
    if (tailwindOn(spec, field)) modify(2, 'Tailwind');
    if (spec.para && ab?.slug !== 'quick-feet') modify(0.5, 'Paralysis');
    else if (spec.para) steps.push({ label: 'Quick Feet ignores paralysis penalty', value: v });
    return { speed: v, steps, priority: spec.priority | 0, ability: ab };
  }
  /** Sort key: priority desc, then speed (desc normally, asc under Trick Room). Returns comparator. */
  function comparator(trickRoom) {
    return (a, b) => (b.priority - a.priority) || (trickRoom ? a.speed - b.speed : b.speed - a.speed);
  }
  /** Relationship of A vs B on a given field: 'faster' | 'tie' | 'slower' from A's perspective */
  function relation(a, b, trickRoom) {
    if (a.priority !== b.priority) return a.priority > b.priority ? 'faster' : 'slower';
    if (a.speed === b.speed) return 'tie';
    const aFirst = trickRoom ? a.speed < b.speed : a.speed > b.speed;
    return aFirst ? 'faster' : 'slower';
  }
  /** Reverse-solve: minimal tweaks for `entity` (spec) to strictly beat `target` speed. Each tweak carries the spec `patch` that applies it. */
  function solve(entity, spec, field, ABILITIES, target, trickRoom) {
    const targetPriority = typeof target === 'object' ? target.priority : 0;
    if (spec.priority > targetPriority) return [{ label: 'already moves first (higher priority)', ok: true }];
    if (spec.priority < targetPriority) return [{ label: 'target has higher priority; Speed changes cannot move first', blocked: true }];
    target = typeof target === 'object' ? target.speed : target;
    const beats = s => (trickRoom ? s < target : s > target);
    const out = [];
    const cur = compute(entity, spec, field, ABILITIES).speed;
    if (beats(cur)) return [{ label: 'already outspeeds', ok: true }];
    if (!trickRoom) {
      for (let sp = spec.sp + 1; sp <= 32; sp++) { const s = compute(entity, { ...spec, sp }, field, ABILITIES).speed; if (beats(s)) { out.push({ label: `SP ≥ ${sp} (${s})`, patch: { sp } }); break; } }
      if (spec.align < 1) for (let sp = 0; sp <= 32; sp++) { const s = compute(entity, { ...spec, sp, align: 1 }, field, ABILITIES).speed; if (beats(s)) { out.push({ label: `+Spe alignment, SP ≥ ${sp} (${s})`, patch: { sp, align: 1 } }); break; } }
      if (!entity.mega && spec.item !== 'scarf') { const s = compute(entity, { ...spec, item: 'scarf' }, field, ABILITIES).speed; if (beats(s)) out.push({ label: `Choice Scarf (${s})`, patch: { item: 'scarf' } }); }
      for (let st = spec.stage + 1; st <= 6; st++) { const s = compute(entity, { ...spec, stage: st }, field, ABILITIES).speed; if (beats(s)) { out.push({ label: `Stage ${st > 0 ? '+' : ''}${st} (${s})`, patch: { stage: st } }); break; } }
      if (!tailwindOn(spec, field)) { const s = compute(entity, { ...spec, tailwind: true }, field, ABILITIES).speed; if (beats(s)) out.push({ label: `Tailwind (${s})`, patch: { tailwind: true } }); }
    } else {
      for (let sp = spec.sp - 1; sp >= 0; sp--) { const s = compute(entity, { ...spec, sp }, field, ABILITIES).speed; if (beats(s)) { out.push({ label: `SP ≤ ${sp} (${s})`, patch: { sp } }); break; } }
      if (spec.align > -1) for (let sp = 32; sp >= 0; sp--) { const s = compute(entity, { ...spec, sp, align: -1 }, field, ABILITIES).speed; if (beats(s)) { out.push({ label: `−Spe alignment, SP ≤ ${sp} (${s})`, patch: { sp, align: -1 } }); break; } }
      if (!entity.mega && spec.item !== 'ironball') { const s = compute(entity, { ...spec, item: 'ironball' }, field, ABILITIES).speed; if (beats(s)) out.push({ label: `Iron Ball (${s})`, patch: { item: 'ironball' } }); }
      for (let st = spec.stage - 1; st >= -6; st--) { const s = compute(entity, { ...spec, stage: st }, field, ABILITIES).speed; if (beats(s)) { out.push({ label: `Stage ${st} (${s})`, patch: { stage: st } }); break; } }
    }
    if (!out.length) out.push({ label: 'cannot outspeed with speed tweaks alone (needs priority)' });
    return out;
  }
  return { DEFAULT_SPEC, ITEMS, ITEM_LABEL, merge, baseSpeed, compute, comparator, relation, solve, activeAbility, tailwindOn, clampSp };
})();
if (typeof module !== 'undefined') module.exports = Engine;
