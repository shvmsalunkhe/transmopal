/* =====================================================================================
   LOAD CHECKS (2026-12, R8)
   -------------------------------------------------------------------------------------
   1. The typed sizes of the gear, compound, planetary, cycloidal and strain-wave forms are
      saved with the project (before R8 only tooth counts survived a restart).
   2. Strength checks for bevel, worm, compound, planetary, cycloidal and strain-wave drives,
      plus tooth-flank contact for all gears. All are first-pass textbook formulas:
        Lewis bending (Shigley 14-7), Tredgold virtual teeth and the (Ao-b)/Ao factor (bevel),
        Buckingham wheel bending and worm efficiency (Shigley 15, 13-46),
        Hertz line contact (Shigley 3-19), ring under two opposite loads (Roark, thin ring).
      Numbers that are engineering assumptions, not measurements, are in ASSUME below.
   3. Worm: a largest wheel outside diameter picks the module.
   4. "Size it for this load": tries standard modules until the checks pass.
   ===================================================================================== */
(function () {
  'use strict';
  const J = window.Journey;
  if (!J || J.__r8) return;
  J.__r8 = true;
  const $ = id => document.getElementById(id);
  const num0 = (id, d) => { const e = $(id), v = e && e.value !== '' ? Number(e.value) : NaN; return Number.isFinite(v) ? v : d; };

  const ASSUME = {
    duty: { intermittent: 1, regular: .5, continuous: .3 },   // usable share of static strength under repeated tooth load
    dutyHeat: { intermittent: .2, regular: .5, continuous: 1 }, // share of time the drive turns
    nu: .38, steelE: 210000, steelNu: .3,
    muGrease: { PA: .10, other: .15 }, muDry: { PA: .20, other: .35 },
    share: 1.5,      // the worst cycloidal pin / planet carries this much more than the ideal share
    hConv: 12,       // W/(m2 K), still air on a closed printed housing
    ambient: 25
  };

  /* ---------- pure formulas (N, mm, MPa) ---------- */
  const F = {
    Estar(E1, nu1, E2, nu2) { return 1 / ((1 - nu1 * nu1) / E1 + (1 - nu2 * nu2) / E2); },
    hertz(Fn, b, R, Es) { return Math.sqrt(Fn * Es / (Math.PI * b * R)); },
    eq(p0) { return .3 * Math.sqrt(3) * p0; },              // same conversion as the cam check
    flank(Ft, b, d1, d2, pa, Es, internal) {                // contact at the pitch point
      const r1 = d1 * Math.sin(pa) / 2, r2 = d2 * Math.sin(pa) / 2;
      return F.hertz(Ft / Math.cos(pa), b, internal ? r1 * r2 / (r2 - r1) : r1 * r2 / (r1 + r2), Es);
    },
    bevelStress(Ft, b, m, z, delta, Ao, Kv) { return lewisStress(Ft, b, m, z / Math.cos(delta), Kv) * Ao / (Ao - b); },
    wormEta(lead, pa, mu) { return (Math.cos(pa) - mu * Math.tan(lead)) / (Math.cos(pa) + mu / Math.tan(lead)); },
    wormY(paDeg) { const t = [[14.5, .1], [20, .125], [25, .15], [30, .175]]; if (paDeg <= 14.5) return .1; for (let i = 1; i < t.length; i++) if (paDeg <= t[i][0]) return t[i - 1][1] + (t[i][1] - t[i - 1][1]) * (paDeg - t[i - 1][0]) / (t[i][0] - t[i - 1][0]); return .175; },
    wormBend(FtW, m, lead, Fe, paDeg) { return FtW / (Math.PI * m * Math.cos(lead) * Fe * F.wormY(paDeg)); },
    /* pin forces on a cycloidal disc: every force passes through the pitch point at e*N from the ring centre;
       force is proportional to the lever about the disc centre, on the loaded half of the pins */
    cycloid(c, T, th, Es) {
      let best = { p0: 0, F: 0 };
      for (let k = 0; k < 12; k++) {
        const L = [];
        let s2 = 0;
        for (let i = 0; i < c.N; i++) {
          const q = 2 * Math.PI * (i + k / 12) / c.N, sn = Math.sin(q);
          if (sn <= 1e-6) continue;
          const d2 = c.R * c.R + (c.e * c.N) ** 2 - 2 * c.R * c.e * c.N * Math.cos(q), l = c.e * (c.N - 1) * c.R * sn / Math.sqrt(d2);
          const den = c.R * c.R + c.e * c.e * c.N ** 3 - c.R * c.e * c.N * (c.N + 1) * Math.cos(q);
          const inv = Math.abs(den) < 1e-9 ? 0 : 1 / (Math.pow(d2, 1.5) / den - c.rp);
          L.push([l, Math.max(1e-6, 1 / c.rp + inv)]); s2 += l * l;
        }
        for (const [l, invR] of L) { const Fi = T * l / s2, p0 = F.hertz(Fi, th, 1 / invR, Es); if (Fi > best.F) best.F = Fi; if (p0 > best.p0) best.p0 = p0; }
      }
      return best;
    },
    ringBend(E, w0, s, r) { return (1 / Math.PI) / ((Math.PI / 4 - 2 / Math.PI) / 2) * E * w0 * (s / 2) / (r * r); }, // M = FR/pi, w0 = 0.0744 F R^3/EI
    tubeShear(T, r, s) { return T / (2 * Math.PI * r * r * s); }
  };

  const matE = k => ((PRINT_MATERIALS[k] || {}).modulus || 2) * 1000;
  const label = k => (PRINT_MATERIALS[k] || {}).label || k;
  const duty = () => (J.J.req && J.J.req.duty) || 'intermittent';

  /* one checked item: name, stress, allowable (static), wanted safety factor, printed-part index, how it was computed */
  function item(name, stress, allow, sf, idx, how) {
    const k = ASSUME.duty[duty()] || 1, lim = allow * k, u = stress * sf / Math.max(1e-9, lim);
    return { name, stress, allow, lim, sf, idx, how, u, level: !(lim > 0) ? 'warn' : u <= 1 ? 'pass' : u <= sf ? 'warn' : 'fail' };
  }
  const eff = (mat, ori, inf, walls) => matStrength(mat, ori || 'XY', inf || 60, walls || 5, .16).effective || 0;

  const CHECK = {
    gear() {
      const S = J.spec(J.mech()); if (!S || !S.g) return null;
      const g = S.g, b = n('face'), T = n('gTorque') * 1000, rpm = n('gRPM'), sf = Math.max(1, n('gSF') || 2), al = syncGearAllow(), a1 = al.a.effective || 0, a2 = al.b.effective || 0;
      const k1 = $('gearMat1').value, k2 = $('gearMat2').value, Es = F.Estar(matE(k1), ASSUME.nu, matE(k2), ASSUME.nu), pa = g.pa * Math.PI / 180, items = [], notes = [];
      if (g.fam === 'worm') return worm(g, T, rpm, sf, a2, k2);
      if (g.fam === 'bevel') {
        const Sg = S.shaftAngle * Math.PI / 180, dl1 = Math.atan(Math.sin(Sg) / (g.z2 / g.z1 + Math.cos(Sg))), dl2 = Sg - dl1, d1 = g.m * g.z1, Ao = d1 / 2 / Math.sin(dl1);
        const be = Math.min(b, .4 * Ao), Ft = 2 * T / d1, Kv = barthKv(Math.PI * d1 * rpm / 60000), s1 = F.bevelStress(Ft, be, g.m, g.z1, dl1, Ao, Kv), s2 = F.bevelStress(Ft, be, g.m, g.z2, dl2, Ao, Kv);
        items.push(item('Bevel gear 1 tooth root', s1, a1, sf, 0, 'Lewis with virtual teeth z/cos δ'), item('Bevel gear 2 tooth root', s2, a2, sf, 1, 'Lewis with virtual teeth z/cos δ'));
        const r1 = d1 / Math.cos(dl1), r2 = g.m * g.z2 / Math.max(.05, Math.cos(dl2)), km = 1 - be / Ao / 2;
        items.push(item('Bevel tooth flanks', F.eq(F.flank(Ft * Kv / km, be, r1 * km, r2 * km, pa, Es)), Math.min(a1, a2), sf, -1, 'Hertz contact at mid-face'));
        if (b > Ao / 3 + 1e-6) notes.push(['warn', `Face width ${fu(b, 1)} mm is more than a third of the cone distance (${fu(Ao, 1)} mm). The narrow end of the teeth carries little; use ${fu(Ao / 3, 1)} mm or less.`]);
        window.lastGearStrength = { Ft, s1, s2, Kv };
        return { items, notes };
      }
      const L = window.lastGearStrength || {}, z2 = g.z2, d1 = g.d1, d2 = g.d2;
      const Ft = 2 * T / d1, Kv = barthKv(Math.PI * d1 * rpm / 60000), at = Math.atan(Math.tan(pa) / Math.cos(g.beta));
      const p0 = F.flank(Ft * Kv, b, d1, d2, at, Es);
      if (duty() !== 'intermittent') items.push(item('Gear 1 tooth root', L.s1, a1, sf, 0, 'Lewis'), item('Gear 2 tooth root', L.s2, a2, sf, 1, 'Lewis'));
      items.push(item('Tooth flanks', F.eq(p0), Math.min(a1, a2), sf, -1, 'Hertz contact at the pitch point'));
      return { items, notes, z2 };
    },
    train() {
      const S = J.spec('compound'); if (!S) return null;
      const m = S.m, b = S.face, mat = $('trainMat').value, al = eff(mat, $('trainOrient').value, n('trainInfill'), n('trainWalls')), sf = 2, e = Math.min(1, n('eff') / 100 || 1), Es = F.Estar(matE(mat), ASSUME.nu, matE(mat), ASSUME.nu), items = [];
      let T = n('torque') * 1000, rpm = n('rpm');
      S.st.forEach(([a, c], i) => {
        const Ft = 2 * T / (m * a), Kv = barthKv(Math.PI * m * a * rpm / 60000), ps = lewisStress(Ft, b, m, a, Kv), gs = lewisStress(Ft, b, m, c, Kv);
        items.push(item(`Stage ${i + 1} pinion z${a}`, ps, al, sf, i ? 1 : 0, 'Lewis'), item(`Stage ${i + 1} gear z${c}`, gs, al, sf, 1, 'Lewis'),
          item(`Stage ${i + 1} tooth flanks`, F.eq(F.flank(Ft * Kv, b, m * a, m * c, 20 * Math.PI / 180, Es)), al, sf, -1, 'Hertz contact'));
        T *= c / a * e; rpm *= a / c;
      });
      return { items, notes: [] };
    },
    planetary() {
      const P = window.lastPlanet; if (!P || P.mode === 'diff') return null;
      const i0 = 1 + P.Nr / P.Ns, Ts = P.torque * 1000 / (P.mode === 'carrier_in_sun_out' ? i0 : 1), Ft = 2 * Ts / P.dS / P.Np * (P.Np > 1 ? 1.25 : 1), w = P.k.w;
      const Kv = barthKv(Math.PI * P.dS * Math.abs((w.s || 0) - (w.c || 0)) / 60000), o = $('planetOrient').value, sf = 2, a = id => eff($(id).value, o), pa = 20 * Math.PI / 180, E = id => matE($(id).value);
      const items = [item('Sun tooth root', lewisStress(Ft, P.face, P.m, P.Ns, Kv), a('sunMat'), sf, 0, 'Lewis'), item('Planet tooth root', lewisStress(Ft, P.face, P.m, P.Zp, Kv), a('planetMat') * .7, sf, 1, 'Lewis; planet teeth bend both ways, 70 % of the strength is used'),
        item('Sun and planet flanks', F.eq(F.flank(Ft * Kv, P.face, P.dS, P.dP, pa, F.Estar(E('sunMat'), ASSUME.nu, E('planetMat'), ASSUME.nu))), Math.min(a('sunMat'), a('planetMat')), sf, -1, 'Hertz contact'),
        item('Ring tooth root', lewisStress(Ft, P.face, P.m, P.Nr, Kv), a('ringMat'), sf, 2, 'Lewis, external form factor (conservative)')];
      return { items, notes: [] };
    },
    cycloidal() {
      const S = J.spec('cycloidal'); if (!S || !S.c) return null;
      const c = S.c, be = S.BE || S.B1, th = Math.max(c.th, be[3] + .4), To = c.torque * 1000 * c.reduction * c.eff, mat = $('discMat').value, al = eff(mat, $('discOrient').value), sf = 2, Es = F.Estar(matE(mat), ASSUME.nu, ASSUME.steelE, ASSUME.steelNu);
      const r = F.cycloid(c, To * ASSUME.share, th, Es), nOut = Math.min(8, Math.max(3, Math.floor((c.N - 1) / 2))), rp = Math.max(1.5, Math.round(c.rp * .8 * 2) / 2), rh = rp + c.e + .15, Q = 4 * To * ASSUME.share / (nOut * c.outR);
      const items = [item('Disc lobes on the ring pins', F.eq(r.p0), al, sf, 0, `Hertz contact, worst pin ${fu(r.F, 0)} N`), item('Disc holes on the output pins', F.eq(F.hertz(Q, th, rp * rh / (rh - rp), Es)), al, sf, 0, `Hertz contact, worst pin ${fu(Q, 0)} N`)], notes = [];
      const Fj = To / (c.e * (c.N - 1)), d = be[2], pv = Fj / (d * th) * Math.PI * d * c.rpm / 60000, lim = (PRINT_MATERIALS[mat] || {}).pv || .05, dh = ASSUME.dutyHeat[duty()] || 1;
      const x = pv * dh / lim;
      notes.push([x <= 1 ? 'pass' : 'warn', `Eccentric cam running in the disc: ${fu(Fj, 0)} N at ${fu(Math.PI * d * c.rpm / 60000, 2)} m/s, PV ${fu(pv, 2)} MPa·m/s, about ${fu(x, 1)} × what dry ${label(mat)} takes at ${duty()} duty.${x > 1 ? ' It will wear and get hot. Keep it well greased and the runs short, lower the input speed, or fit a ball bearing on the cam.' : ''}`]);
      return { items, notes };
    },
    harmonic() {
      const S = J.spec('harmonic'); if (!S || !S.h) return null;
      const h = S.h, wall = Math.max(.8, S.wall || .8), Rin = h.fs * h.hm / 2 - 1.25 * h.hm - wall, r = Rin + wall / 2, dl = (h.cs - h.fs) * h.hm / 2, mat = $('flexMat').value, To = n('htorque') * 1000 * h.fs / (h.cs - h.fs) * n('heff') / 100;
      const sb = F.ringBend(matE(mat), dl, wall, r), tt = F.tubeShear(To, r, wall), s = Math.sqrt(sb * sb + 3 * tt * tt);
      return { items: [item('Flexspline cup wall', s, eff(mat) * .7, 2, 0, `bending ${fu(sb, 1)} MPa from the wave generator, twisting ${fu(tt, 1)} MPa; bends both ways, 70 % of the strength is used`)], notes: [] };
    }
  };
  function worm(g, T, rpm, sf, a2, mat) {
    const lead = Math.atan(g.starts / g.q), d1 = g.q * g.m, d2 = g.m * g.z2, i = g.z2 / g.starts, pa = g.pa * Math.PI / 180, fam = (PRINT_MATERIALS[mat] || {}).fam === 'PA' ? 'PA' : 'other';
    const mu = (($('wormLube') || {}).value === 'dry' ? ASSUME.muDry : ASSUME.muGrease)[fam], eta = Math.max(0, F.wormEta(lead, pa, mu)), To = T * i * eta, Ft = 2 * To / d2, Fe = Math.min(g.face, 2 * d1 / 3);
    const vs = Math.PI * d1 * rpm / 60000 / Math.cos(lead), Kv = barthKv(Math.PI * d2 * rpm / i / 60000), s = F.wormBend(Ft, g.m, lead, Fe, g.pa) * Kv, loss = T / 1000 * rpm * 2 * Math.PI / 60 * (1 - eta) * (ASSUME.dutyHeat[duty()] || 1);
    const X = d2 + 2 * g.m + 16, Y = d2 + d1 + 4 * g.m + 16, Z = Math.max(g.face, d1 + 2 * g.m) + 24, A = 2 * (X * Y + X * Z + Y * Z) / 1e6, Tw = ASSUME.ambient + loss / (ASSUME.hConv * A), max = (PRINT_MATERIALS[mat] || {}).maxT || 60;
    const lock = mu >= Math.cos(pa) * Math.tan(lead), notes = [];
    notes.push(['info', `Efficiency about ${fu(eta * 100, 0)} % (friction ${mu} assumed), so the wheel gives ${fu(To / 1000, 2)} N·m. ${lock ? 'It should hold its load with the motor off, but vibration can still let it creep.' : 'The load can turn it backwards when the motor is off.'}`]);
    notes.push([Tw <= max ? 'pass' : 'warn', `Heat: ${fu(loss, 1)} W lost on average at ${duty()} duty, housing near ${fu(Tw, 0)} °C in still air (${label(mat)} is good to about ${max} °C).${Tw > max ? ' Slow it down, grease it, or use more starts.' : ''}`]);
    const it = item('Worm wheel tooth root', s, a2, sf, 1, `Buckingham bending, ${fu(Ft, 0)} N on ${fu(Fe, 1)} mm of face, sliding ${fu(vs, 2)} m/s`);
    window.lastGearStrength = { Ft, s1: NaN, s2: s, Kv };
    return { items: [it], notes, eta, To, Tw, loss, lead };
  }

  function run(tab) { try { const r = CHECK[tab] ? CHECK[tab]() : null; if (r) r.items = r.items.filter(x => Number.isFinite(x.stress)); return r; } catch (x) { mtdLog('error in load check', x); return null; } }
  const worst = r => r.items.reduce((a, b) => b.u > a.u ? b : a, { u: 0 });
  window.MTD_LOADS = { F, ASSUME, run };

  /* text for step 3: one line for everything that passes, one line per problem */
  function lines(tab, r) {
    if (!r || !r.items.length) return [];
    const out = [], bad = r.items.filter(x => x.level !== 'pass'), w = worst(r), d = duty();
    const t = x => `${x.name}: ${fu(x.stress, 1)} MPa against ${fu(x.lim, 1)} MPa ${d === 'intermittent' ? 'strength' : `usable at ${d} duty`}, safety ${fu(x.lim / x.stress, 2)} (want ${fu(x.sf, 1)}). ${x.how}.`;
    bad.sort((a, b) => b.u - a.u).slice(0, 3).forEach(x => out.push([x.level, t(x)]));
    if (!bad.length) out.push(['pass', `Load check passed, ${r.items.length} point${r.items.length > 1 ? 's' : ''}. Tightest: ${t(w)}`]);
    return out.concat(r.notes);
  }
  const dn = J.designNotices;
  J.designNotices = function (tab) {
    const out = dn.apply(this, arguments).filter(x => !/^Bevel and worm strength|NOT TESTED here/.test(x[1]));
    /* standing advice that is true for every design is information, not a warning about this design */
    const advice = /^(Simplified straight-bevel sizing|Worm set geometry is not|Kinematics: fixed ring pins|Flexspline selected:)/;
    return lines(tab, run(tab)).concat(out.map(x => x[0] === 'warn' && advice.test(x[1]) ? ['info', x[1]] : x));
  };
  /* result card in the calculator panels */
  const HOST = { gear: 'gearStrengthResult', train: 'trainNotes', planetary: 'planetNotes', cycloidal: 'cyWarnings', harmonic: 'harmParts' };
  function card(tab) {
    const host = $(HOST[tab]); if (!host) return;
    const fam = $('family').value;
    const id = 'loads-' + tab; let el = $(id);
    const r = (tab === 'gear' ? ['spur', 'helical', 'bevel', 'worm'].includes(fam) && J.spec(fam) : true) ? run(tab) : null;
    if (tab === 'gear' && (fam === 'bevel' || fam === 'worm')) host.innerHTML = '';
    if (!el) { el = document.createElement('div'); el.id = id; host.after(el); }
    if (!r || !r.items.length) { el.innerHTML = ''; return; }
    el.innerHTML = '<h3>Load check</h3><div class="tablewrap"><table><tr><th>Where</th><th>Stress</th><th>Usable</th><th>Safety</th></tr>' + r.items.map(x => `<tr><td>${esc(x.name)}<div class="hint">${esc(x.how)}</div></td><td>${fu(x.stress, 1)} MPa</td><td>${fu(x.lim, 1)} MPa</td><td><span class="b ${x.level}">${fu(x.lim / x.stress, 2)}</span></td></tr>`).join('') + '</table></div>' + (r.notes || []).map(x => `<p class="hint">${esc(x[1])}</p>`).join('') + '<p class="hint">First-pass estimate for printed parts. Not covered: tooth wear, moisture, impact and print defects. Test before you rely on it.</p>';
  }
  ['gear:gearStrengthCalc', 'train:trainCalc', 'planetary:planetaryCalc', 'cycloidal:cycloidCalc', 'harmonic:harmonicCalc'].forEach(s => {
    const [tab, fn] = s.split(':'), f0 = window[fn];
    window[fn] = function () { const r = f0.apply(this, arguments); clearTimeout(card['t' + tab]); card['t' + tab] = setTimeout(() => { try { card(tab); } catch (x) { mtdLog('error in load card', x); } }, 60); return r; };
  });

  /* step 7 (print screening) uses the same stresses */
  const cp = J.calcParts;
  J.calcParts = function () {
    const base = cp.apply(this, arguments), tab = this.designTab();
    if (!CHECK[tab]) return base;
    const r = run(tab); if (!r) return base;
    const out = base.slice();
    r.items.forEach(x => { if (x.idx < 0) return; const o = out[x.idx]; if (!o || !o.__r8) out[x.idx] = { ...(o || {}), name: x.name, stress: x.stress, note: x.name + ': ' + x.how + '.', __r8: true }; else if (x.stress > o.stress) Object.assign(o, { stress: x.stress, note: x.name + ': ' + x.how + '.' }); });
    if (tab === 'train' && out[2] === undefined) out[2] = base[1];
    return out;
  };

  /* ---------- worm: largest wheel outside diameter picks the module ---------- */
  const MSTEP = .05, solved = J.applySolved;
  const fitM = (od, z) => Math.max(.3, Math.floor(od / (z + 2) / MSTEP + 1e-6) * MSTEP);
  J.applySolved = function (mech) {
    let r = solved.apply(this, arguments);
    if (mech !== 'worm') return r;
    const od = num0('wheelOdMax', 0);
    if (od > 0) for (let k = 0; k < 5; k++) {
      const m = fitM(od, num0('z2', 20));
      if (Math.abs(m - num0('m', 1)) < 1e-9) break;
      setVal('m', +m.toFixed(2), true);
      r = solved.apply(this, arguments);
    }
    return r;
  };
  const te = J.trackEdit;
  J.trackEdit = function (e) {
    if (e && e.isTrusted && e.target && e.target.id === 'm' && (this.viewMech || this.mech()) === 'worm' && num0('wheelOdMax', 0) > 0) {
      $('wheelOdMax').value = '';
      toast('Module set by you, so the wheel diameter limit is off');
    }
    return te.apply(this, arguments);
  };
  const fam0 = window.syncGearFamilyFields;
  window.syncGearFamilyFields = function () { const r = fam0.apply(this, arguments), w = $('family').value === 'worm'; ['wormBox3', 'wormBox4'].forEach(i => { $(i).style.display = w ? '' : 'none'; }); const bk = [...document.querySelectorAll('#gear .field')].find(f => /^Bevel back thickness/.test((f.querySelector('label') || {}).textContent || '')); if (bk) bk.style.display = $('family').value === 'bevel' ? '' : 'none'; return r; };
  $('m').closest('.field').after($('wormBox3'));
  const st = document.createElement('style');
  st.textContent = '#driveRow label{display:flex;align-items:center;gap:8px;width:100%;text-align:left}#driveRow input{width:auto;flex:none;margin:0}';
  document.head.appendChild(st);
  $('family').onchange = window.syncGearFamilyFields; window.syncGearFamilyFields();

  const rq = J.reqChecks;
  J.reqChecks = function (tab) {
    const out = rq.apply(this, arguments).filter(x => !/^A worm drive is unsuitable below/.test(x[1]));
    if (this.mech() !== 'worm') return out;
    const T = this.J.req.ratio, z = num0('z2', 0), st = num0('starts', 1), od = num0('wheelOdMax', 0), m = num0('m', 1), O = m * (z + 2);
    if (od > 0) out.push([O <= od + 1e-6 ? 'pass' : 'fail', `Wheel outside diameter ${fu(O, 1)} mm, limit ${fu(od, 1)} mm, module ${fu(m, 2)}`]);
    if (Math.abs(z / st - T) / T > .03) {
      const s = [1, 2, 3, 4].filter(k => Math.abs(k * T - Math.round(k * T)) < .01 * k * T && Math.round(k * T) >= 20);
      out.push(['info', `${z} teeth can only give ${[1, 2, 3, 4].map(k => fu(z / k, 2)).join(', ')} : 1 with 1 to 4 starts. ` + (s.length ? `For ${fu(T, 2)} : 1 use ${s.map(k => `${Math.round(k * T)} teeth with ${k} start${k > 1 ? 's' : ''}`).join(', or ')}.` : `${fu(T, 2)} : 1 is not possible with a wheel of 20 teeth or more.`)]);
    }
    return out;
  };

  /* ---------- size it for this load ---------- */
  const SIZE = { spur: ['m', 'face'], helical: ['m', 'face'], bevel: ['m', 'face'], worm: ['m', 'face'], compound: ['trainM', 'trainFace'], planetary: ['planetM', 'planetFace'] };
  const MODS = [.5, .6, .8, 1, 1.25, 1.5, 1.75, 2, 2.5, 3, 3.5, 4, 5, 6];
  const okRatio = mech => { const s = J.ratioState(mech); return !s || s.status === 'pass'; };
  J.sizeForLoad = function (quiet) {
    const mech = this.mech(), f = SIZE[mech];
    if (mech === 'cycloidal') return this.sizeCycloid(quiet);
    if (!f) return false;
    const tab = this.designTab(), m0 = num0(f[0], 1), b0 = num0(f[1], 8), wasOk = okRatio(mech), limit = mech === 'worm' && num0('wheelOdMax', 0) > 0;
    const set = (m, b) => { if (!limit) setVal(f[0], m, true); setVal(f[1], b, true); this.applyReq(true); this.calcTab(); };
    const good = () => { const r = run(tab); return r && r.items.length && worst(r).u <= 1 && (okRatio(mech) || !wasOk) && !r.notes.some(x => x[0] === 'warn' && /Face width/.test(x[1])); };
    let hit = null;
    const list = limit ? [m0] : MODS.filter(m => m >= m0 - 1e-9);
    if (!limit && !list.includes(m0)) list.unshift(m0);
    outer: for (const m of list) for (const k of (mech === 'bevel' ? [6, 8] : [8, 12])) {
      const b = Math.max(b0, Math.round(k * m * 2) / 2);
      if (!limit && b === b0 && m === m0 && k === 12) continue;
      set(m, b); if (good()) { hit = [num0(f[0], m), b]; break outer; }
    }
    if (!hit) set(m0, b0);
    if (!quiet) {
      toast(hit ? `Sized for the load: module ${fu(hit[0], 2)}, face width ${fu(hit[1], 1)} mm` : 'No size up to module 6 carries this load inside your envelope. Try a stronger material, more stages or less torque.');
      this.recompute('sized for the load'); saveSoon();
    }
    return hit;
  };
  /* cycloidal: grow the pin circle and the disc together; eccentricity, pins and output circle follow by themselves */
  J.sizeCycloid = function (quiet) {
    const s0 = this.J.cyMin, good = () => { const r = run('cycloidal'); return r && worst(r).u <= 1 && !r.notes.some(x => x[0] === 'warn'); };
    let hit = null;
    outer: for (const R of [0, 30, 40, 50, 60, 70]) for (const T of [0, 10, 14]) {
      this.J.cyMin = { R, T }; this.applyReq(true); this.calcTab();
      if (good()) { hit = [num0('cyR', R), num0('cyT', T)]; break outer; }
    }
    if (!hit) { this.J.cyMin = s0; this.applyReq(true); this.calcTab(); }
    if (!quiet) {
      toast(hit ? `Sized for the load: pin circle radius ${fu(hit[0], 1)}, disc ${fu(hit[1], 1)} mm thick` : 'No disc up to 70 mm pin radius carries this load. Try a stronger material, less torque or a lower speed.');
      this.recompute('sized for the load'); saveSoon();
    }
    return hit;
  };
  /* sizes nobody typed follow the load: checked when step 3 is entered from the steps before it */
  const TYPED = { gear: ['m', 'face', 'wheelOdMax'], train: ['trainM', 'trainFace'], planetary: ['planetM', 'planetFace'], cycloidal: ['cyR', 'cyT', 'cyE', 'cyPin'] };
  const go0 = J.go;
  J.go = function (k) {
    const from = this.J.step, tab = this.designTab();
    try {
      const ids = TYPED[tab], typed = this.J.typed || {};
      if (k === 3 && !(from >= 3) && ids && !ids.some(i => typed[i])) {
        const f = SIZE[this.mech()], was = f ? num0(f[0], 0) : num0('cyR', 0);
        if (f) { setVal(f[0], $(f[0]).defaultValue, true); setVal(f[1], $(f[1]).defaultValue, true); } else this.J.cyMin = null;
        this.applyReq(true); this.calcTab();
        const r = run(tab);
        if (r && r.items.length && (worst(r).u > 1 || (!f && r.notes.some(x => x[0] === 'warn')))) this.sizeForLoad(true);
        const now = f ? num0(f[0], 0) : num0('cyR', 0);
        if (Math.abs(now - was) > 1e-9) setTimeout(() => toast(f ? `Module set to ${fu(now, 2)} mm so the teeth carry your load` : `Pin circle radius set to ${fu(now, 1)} mm so the disc carries your load`), 50);
      }
    } catch (x) { mtdLog('error sizing', x); }
    return go0.apply(this, arguments);
  };
  const te2 = J.trackEdit;
  J.trackEdit = function (e) {
    const id = e && e.isTrusted && e.target && e.target.id;
    if (id && Object.values(TYPED).some(l => l.includes(id))) (this.J.typed = this.J.typed || {})[id] = true;
    return te2.apply(this, arguments);
  };
  /* step 6: the collision check runs once, on the finished 3D model, after the screen has been drawn
     (it used to run twice, the first time on the previous model) */
  const s6 = J.step6, k6 = J.check6;
  J.step6 = function () { this._in6 = true; try { return s6.apply(this, arguments); } finally { this._in6 = false; } };
  J.check6 = function () {
    const a = this.asm;
    if (!this._in6 && a && a._verify) return k6.apply(this, arguments);
    if ($('aChecks')) $('aChecks').innerHTML = '<div class="chk"><span class="b info">…</span><div>Checking that no parts collide</div></div>';
    if (!this._in6) { clearTimeout(this._t6); this._t6 = setTimeout(() => { if (this.J.step === 6) k6.call(this); }, 60); }
    return 'info';
  };
  /* 3D: throw old materials away after the new model has been drawn once */
  const vr = Viewer.render;
  Viewer.render = function () { const n = this._oldMat ? this._oldMat.length : 0, r = vr.apply(this, arguments); if (n) this._oldMat.splice(0, n).forEach(m => { try { (Array.isArray(m) ? m : [m]).forEach(x => x.dispose()); } catch (x) { mtdLog(x); } }); return r; };
  const rs = J.resetStep;
  J.resetStep = function (k) { if ((k || this.J.step) === 3) { this.J.typed = {}; this.J.cyMin = null; } return rs.apply(this, arguments); };
  const c3 = J.check3;
  J.check3 = function () {
    const w = c3.apply(this, arguments), host = $('dSuggest');
    if (host) {
      const mech = this.mech(), r = SIZE[mech] || mech === 'cycloidal' ? run(this.designTab()) : null, old = $('sizeLoad'); if (old) old.closest('.actions').remove();
      if (r && r.items.length && (worst(r).u > 1 || mech === 'cycloidal' && r.notes.some(x => x[0] === 'warn'))) {
        host.insertAdjacentHTML('beforeend', '<div class="actions" style="margin-top:10px"><button type="button" class="btn small" id="sizeLoad">Size it for this load</button></div>');
        $('sizeLoad').onclick = () => this.sizeForLoad();
      }
    }
    return w;
  };

  /* ---------- typed sizes survive a restart ---------- */
  const SECTIONS = ['gear', 'train', 'planetary', 'cycloidal', 'harmonic'];
  const fieldsOf = () => SECTIONS.flatMap(s => { const e = $(s); return e ? [...e.querySelectorAll('.panel input[id], .panel select[id]')] : []; }).filter(e => e.type !== 'file' && e.type !== 'button' && !e.readOnly && e.id.indexOf('drive') !== 0);
  const save0 = window.saveProject;
  window.saveProject = function () { try { const o = {}; fieldsOf().forEach(e => { o[e.id] = e.type === 'checkbox' ? e.checked : e.value; }); project.inputs = o; } catch (x) { mtdLog(x); } return save0.apply(this, arguments); };
  /* save soon after every typed change, and at once when the window goes away */
  ['input', 'change'].forEach(t => document.addEventListener(t, e => { if (e.isTrusted) saveSoon(); }, true));
  window.addEventListener('pagehide', () => window.saveProject());
  (function restore() {
    const o = project.inputs; if (!o || typeof o !== 'object' || Array.isArray(o)) return;
    try {
      if (o.stages && $('stages')) { setVal('stages', o.stages, true); stageFields(); }
      fieldsOf().forEach(e => {
        if (!Object.prototype.hasOwnProperty.call(o, e.id) || e.id === 'family') return;
        if (e.type === 'checkbox') { e.checked = !!o[e.id]; return; }
        const v = String(o[e.id]);
        if (e.tagName === 'SELECT' ? [...e.options].some(q => q.value === v) : (v === '' || Number.isFinite(Number(v)))) e.value = v;
      });
      if (J.J && J.J.chosen) { J.applyReq(true); J.recompute('project restored'); }
    } catch (x) { mtdLog('error restoring sizes', x); }
  })();

  /* ---------- hand-calculated references ---------- */
  addTests('Load checks (R8)', [
    { name: 'Worm efficiency, 5° lead, 20°, friction 0.05', ref: 'hand-calculated: (0.93969 − 0.05·0.087489)/(0.93969 + 0.05/0.087489) = 0.61893 (Shigley 13-46)', run: () => ({ got: F.wormEta(5 * Math.PI / 180, 20 * Math.PI / 180, .05), exp: .61893, tol: 1e-5, unit: '-' }) },
    { name: 'Worm wheel bending, 300 N, module 2, 10° lead, 10 mm face', ref: 'hand-calculated: 300/(6.28319·0.984808·10·0.125) = 38.786 MPa', run: () => ({ got: F.wormBend(300, 2, 10 * Math.PI / 180, 10, 20), exp: 38.786, tol: .002, unit: 'MPa' }) },
    { name: 'Bevel root stress, 100 N, b 10, m 2, z 20, δ 45°, Ao 40', ref: 'hand-calculated: zv 28.28, Y 0.35386; 100/(20·0.35386)·40/30 = 18.840 MPa', run: () => ({ got: F.bevelStress(100, 10, 2, 20, Math.PI / 4, 40, 1), exp: 18.840, tol: .01, unit: 'MPa' }) },
    { name: 'Flank contact, 100 N, b 10, d 40/80, 20°, E* 1000', ref: 'hand-calculated: R 4.5603 mm; √(106.418·1000/(π·10·4.5603)) = 27.254 MPa', run: () => ({ got: F.flank(100, 10, 40, 80, 20 * Math.PI / 180, 1000), exp: 27.254, tol: .005, unit: 'MPa' }) },
    { name: 'Ring under two opposite rollers, E 2000, push 0.5, wall 1, radius 25', ref: 'hand-calculated: 4.2788·2000·0.5·0.5/625 = 3.423 MPa (Roark: M 0.3183 FR, deflection 0.1488 FR³/EI)', run: () => ({ got: F.ringBend(2000, .5, 1, 25), exp: 3.423, tol: .003, unit: 'MPa' }) },
    { name: 'Tube shear, 5 N·m, radius 25, wall 1', ref: 'hand-calculated: 5000/(2π·625·1) = 1.2732 MPa', run: () => ({ got: F.tubeShear(5000, 25, 1), exp: 1.2732, tol: .0002, unit: 'MPa' }) }
  ]);
  try { if (J.J && J.J.step === 3) J.check3(); } catch (x) { mtdLog(x); }
})();
