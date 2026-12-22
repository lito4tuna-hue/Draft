// Exporta las plantillas de la liga Uesita para importarlas en el draft.
// Uso: abre https://biwenger.as.com con tu sesión iniciada, abre la consola del navegador
// (F12 → Consola), pega TODO este archivo y pulsa Enter. El JSON se copia al portapapeles;
// pégalo en Admin → «1 · Plantillas de Biwenger» → Importar.
(async () => {
  const LEAGUE = '1061386'; // Uesita
  const tok = (localStorage.getItem('satellizer_token') || '').replace(/^"|"$/g, '');
  const base = { Authorization: 'Bearer ' + tok, 'X-Lang': 'es' };
  const acc = await (await fetch('/api/v2/account', { headers: base })).json();
  const me = acc.data.leagues.find((l) => String(l.id) === LEAGUE);
  const H = { ...base, 'X-League': LEAGUE, 'X-User': String(me.user.id) };
  const comp = await (await fetch('https://cf.biwenger.com/api/v2/competitions/la-liga/data?lang=es&score=5')).json();
  const P = comp.data.players, T = comp.data.teams;
  const lg = await (await fetch('/api/v2/league?include=all&fields=*,standings', { headers: H })).json();
  const teams = [];
  for (const s of lg.data.standings) {
    const u = await (await fetch('/api/v2/user/' + s.id + '?fields=*,players(id,owner)', { headers: H })).json();
    teams.push({
      id: String(s.id), name: s.name, rank: s.position,
      players: (u.data.players || []).map((p) => {
        const q = P[p.id] || {};
        return { id: String(p.id), name: q.name || '#' + p.id, pos: ['?', 'PT', 'DF', 'MC', 'DL'][q.position] || '?', club: (T[q.teamID] || {}).name || '', value: q.price ?? null };
      }),
    });
  }
  const out = JSON.stringify({ source: 'Biwenger · Uesita · ' + new Date().toLocaleString('es-ES'), teams });
  try { await navigator.clipboard.writeText(out); console.log('✅ Copiado al portapapeles:', teams.map((t) => `${t.rank}. ${t.name} (${t.players.length})`).join(' · ')); }
  catch { console.log(out); console.log('Copia el texto de arriba.'); }
})();
