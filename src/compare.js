// Focused comparison UI shares the engine, field, and set controls with the full-tier workspace.
const CMP_PRESETS = {max:{sp:32,align:1}, base:{sp:0,align:0}, min:{sp:0,align:-1}, scarf:{sp:32,align:1,item:'scarf'}};
const CMP_HOST = {mine:'cmpMine', opponent:'cmpOpponent'};
const CMP_SIDE = {mine:'A', opponent:'B'};
let cmpSolutions = [];
let cmpLastPreset = 'max'; // the preset to return to when an edited (custom) opponent is reset
function compareSpec(side) {
  return Engine.merge(S.compare[side].spec, {side:CMP_SIDE[side]});
}
function compareCalc(side, entity) {
  return Engine.compute(entity || ENT[S.compare[side].ent], compareSpec(side), S.field, AB);
}
function changeView(view) {
  S.compare.view = view; save(); renderCompare();
}
function renderCompare() {
  S.compare ||= StateModel.defaultCompare(DATA);
  const compare = S.compare.view === 'compare';
  $('compareView').hidden = !compare; $('tiersView').hidden = compare;
  $('viewCompare').setAttribute('aria-pressed',String(compare)); $('viewTiers').setAttribute('aria-pressed',String(!compare));
  // Each Compare card has its own Tailwind switch, so the side toggles only appear with the full tiers.
  $('fieldTW').hidden = compare;
  if (!compare) return;
  $('cmpSearch').value = S.compare.search;
  renderPreset(); renderSetCard('mine'); renderSetCard('opponent'); renderMatchup(); renderCompareRoster();
}
function renderPreset() {
  if (S.compare.preset !== 'custom') cmpLastPreset = S.compare.preset;
  $('cmpPreset').innerHTML = [['max','Max'],['base','Uninvested'],['min','Min'],['scarf','Scarf']]
    .map(([v,label]) => `<button type="button" data-preset="${v}" aria-pressed="${S.compare.preset === v}">${label}</button>`).join('');
}
function renderSetCard(side) {
  const set = S.compare[side], e = ENT[set.ent], sp = compareSpec(side);
  const host = $(CMP_HOST[side]);
  host.dataset.cmpSide = side;
  host.innerHTML = `<div class="setHeading">${sprite(e)}<div class="setName"><span>${side === 'mine' ? 'Your Pokémon' : 'Opponent'}</span><button data-choose="${side}" aria-label="Change ${side === 'mine' ? 'your Pokémon' : 'opponent'}: ${esc(e.name)}" title="Change Pokémon">${esc(e.name)}${ICON.down}</button></div><button type="button" class="sm ghost icon" data-reset aria-label="Reset ${side === 'mine' ? 'your Pokémon' : 'the opponent'}" title="${side === 'mine' ? 'Reset this Pokémon to a plain Max Speed set' : 'Reset the opponent to the selected preset'}">${ICON.reset}</button></div>` +
    specControls({...sp, tailwind:Engine.tailwindOn(sp, S.field)}, false, e, {calc:compareCalc(side), keys:['align','item','stage','priority','tailwind','para','abil']});
}
function renderMatchup() {
  const mine = compareCalc('mine'), opponent = compareCalc('opponent');
  const relation = Engine.relation(mine, opponent, S.field.trickRoom), diff = mine.speed - opponent.speed;
  const result = $('cmpResult'); result.dataset.relation = relation;
  const reason = mine.priority !== opponent.priority ? `Priority ${mine.priority > 0 ? '+' : ''}${mine.priority} vs ${opponent.priority > 0 ? '+' : ''}${opponent.priority}. Priority decides this matchup.` :
    relation === 'tie' ? 'Same Speed and priority. Either Pokémon can move first.' :
    `${Math.abs(diff)} Speed ${diff > 0 ? 'above' : 'below'} your opponent.${S.field.trickRoom ? ' Trick Room favors lower Speed.' : ''}`;
  result.innerHTML = `<span class="resultKicker">${S.field.trickRoom ? 'Trick Room active' : 'Move order'}</span><h2>${relation === 'faster' ? 'You move first' : relation === 'tie' ? 'It’s a Speed tie' : 'Your opponent moves first'}</h2><p>${reason}</p>`;
  for (const [side, c] of [['mine', mine], ['opponent', opponent]]) paintSpeed($(CMP_HOST[side]).querySelector('[data-speedval]'), c);
  cmpSolutions = relation === 'faster' ? [] : Engine.solve(ENT[S.compare.mine.ent], compareSpec('mine'), S.field, AB, opponent, S.field.trickRoom);
  $('cmpSuggestions').innerHTML = `<h3>${relation === 'faster' ? 'This benchmark is covered' : 'Changes that move you first'}</h3>${relation === 'faster' ? '<p>Your current set already wins this comparison.</p>' :
    `<ul>${cmpSolutions.map((s, i) => s.patch ? `<li><button type="button" class="sm" data-sugg="${i}" title="Apply this change to your set">${esc(s.label)}</button></li>` : `<li class="plain">${esc(s.label)}</li>`).join('')}</ul>${cmpSolutions.some(s => s.patch) ? '<p>Each is an alternative. Select one to apply it to your set.</p>' : ''}`}
    <details><summary>Calculation breakdown</summary><div class="breakdowns">${[[ENT[S.compare.mine.ent].name, mine], [ENT[S.compare.opponent.ent].name, opponent]].map(([name, c]) => `<div><b>${esc(name)}</b><ol>${c.steps.map(step => `<li>${esc(step.label)} → <b>${step.value}</b></li>`).join('')}</ol></div>`).join('')}</div></details>`;
}
function renderCompareRoster() {
  const q = S.compare.search.trim().toLowerCase(), mine = compareCalc('mine');
  const rows = DATA.entities.filter(e => !q || e.name.toLowerCase().includes(q)).map(e => ({e, c:compareCalc('opponent', e)}));
  rows.sort((a, b) => Engine.comparator(S.field.trickRoom)(a.c, b.c) || a.e.name.localeCompare(b.e.name));
  $('cmpCount').textContent = `${rows.length} species and forms, ${S.field.trickRoom ? 'lowest' : 'highest'} Speed first`;
  const host = $('cmpRoster'), scroll = host.scrollTop;
  host.innerHTML = `<div class="rosterLegend"><span>Pokémon</span><span>Speed</span><span>vs yours</span></div>` + (rows.map(({e, c}) => {
    const delta = c.speed - mine.speed, r = Engine.relation(c, mine, S.field.trickRoom);
    return `<button class="rosterRow" data-rival="${e.id}" aria-pressed="${S.compare.opponent.ent === e.id}" aria-label="Compare ${esc(e.name)}, Speed ${c.speed}"><span class="rosterIdentity">${sprite(e)}<span><strong>${esc(e.name)}</strong><small>${e.types.map(x => x[0].toUpperCase() + x.slice(1)).join(' / ')}${e.mega ? ' · Mega' : ''}</small></span></span><span class="rosterSpeed">${c.speed}</span><span class="rosterDelta" data-rel="${r}"><b>${delta > 0 ? '+' : ''}${delta}</b> ${r === 'tie' ? 'tie' : r === 'faster' ? 'before you' : 'after you'}</span></button>`;
  }).join('') || '<p class="emptyRoster">No Pokémon match your search. Try another name.</p>');
  host.scrollTop = scroll;
}
function chooseCompareSpecies(side) {
  modal(`<h2><span>Choose ${side === 'mine' ? 'your Pokémon' : 'an opponent'}</span><button data-close>✕</button></h2><label class="ctl">Search species<input id="chooseSearch" type="search" placeholder="Start typing a name" autofocus></label><div id="chooseList" class="list" style="margin-top:12px"></div>`, m => {
    const input = m.querySelector('#chooseSearch');
    const list = () => {
      const q = input.value.toLowerCase().trim();
      m.querySelector('#chooseList').innerHTML = DATA.entities.filter(e => !q || e.name.toLowerCase().includes(q)).sort((a, b) => a.name.localeCompare(b.name)).slice(0, 60).map(e => `<button class="it" data-pick="${e.id}">${sprite(e)}<span>${esc(e.name)}</span></button>`).join('') || '<p>No matching Pokémon.</p>';
    };
    input.oninput = list;
    m.querySelector('#chooseList').onclick = ev => {
      const button = ev.target.closest('[data-pick]'); if (!button) return;
      S.compare[side].ent = button.dataset.pick; S.compare[side].spec.abil = 'auto';
      if (side === 'mine' && ENT[button.dataset.pick].mega) S.compare[side].spec.item = 'none';
      closeModal(); save(); renderCompare(); $(CMP_HOST[side]).querySelector('[data-choose]').focus();
    };
    list(); input.focus();
  });
}
/** Apply a spec patch to one side. Tailwind belongs to the shared field, so it is routed there. */
function patchCompare(side, patch) {
  const {tailwind, ...rest} = patch;
  if (tailwind !== undefined) { S.field.tailwind[CMP_SIDE[side]] = tailwind; delete S.compare[side].spec.tailwind; renderHeader(); }
  if (Object.keys(rest).length) { Object.assign(S.compare[side].spec, rest); if (side === 'opponent') { S.compare.preset = 'custom'; renderPreset(); } }
  save(); renderMatchup(); renderCompareRoster();
}
/** Undo one side's edits: yours returns to a plain Max Speed set, the opponent to the selected roster preset. */
function resetCompare(side) {
  if (side === 'opponent' && S.compare.preset === 'custom') S.compare.preset = cmpLastPreset;
  S.compare[side].spec = {...CMP_PRESETS[side === 'mine' ? 'max' : S.compare.preset]};
  S.field.tailwind[CMP_SIDE[side]] = false;
  save(); renderHeader(); renderCompare(); $(CMP_HOST[side]).querySelector('[data-reset]').focus();
}
$('viewCompare').onclick = () => changeView('compare');
$('viewTiers').onclick = () => changeView('tiers');
$('cmpSearch').oninput = ev => { S.compare.search = ev.target.value; save(); $('cmpRoster').scrollTop = 0; renderCompareRoster(); };
$('cmpPreset').onclick = ev => {
  const preset = ev.target.closest('[data-preset]')?.dataset.preset; if (!preset) return;
  S.compare.preset = preset; S.compare.opponent.spec = {...CMP_PRESETS[preset]}; save(); renderCompare();
  $('cmpPreset').querySelector(`[data-preset="${preset}"]`).focus();
};
$('cmpRoster').onclick = ev => {
  const row = ev.target.closest('[data-rival]'); if (!row) return;
  S.compare.opponent.ent = row.dataset.rival; save(); renderSetCard('opponent'); renderMatchup();
  // Only change selection styling; leave all roster buttons and keyboard focus in place.
  $('cmpRoster').querySelectorAll('[data-rival]').forEach(b => b.setAttribute('aria-pressed', String(b === row)));
};
$('cmpSuggestions').onclick = ev => {
  const s = cmpSolutions[ev.target.closest('[data-sugg]')?.dataset.sugg]; if (!s?.patch) return;
  patchCompare('mine', s.patch); renderSetCard('mine'); renderMatchup(); $('cmpResult').focus?.();
};
for (const side of ['mine', 'opponent']) {
  const host = $(CMP_HOST[side]);
  wireSpec(host, (k, v) => patchCompare(side, {[k]: v}));
  host.addEventListener('click', ev => {
    const choose = ev.target.closest('[data-choose]'); if (choose) chooseCompareSpecies(choose.dataset.choose);
    if (ev.target.closest('[data-reset]')) resetCompare(side);
  });
  wireSpeed(host, act => {
    const patch = speedPatch(ENT[S.compare[side].ent], compareSpec(side), act, S.field); if (!patch) return;
    syncFlds(host, patch); patchCompare(side, patch);
  });
}
