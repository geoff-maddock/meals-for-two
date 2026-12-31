// The whole household as plain JSON, one row per line, so each save is a readable change in the data repository.
const TABLES = ['recipes', 'ratings', 'plan', 'eaten', 'pantry', 'shop_extra', 'shop_state', 'ideas', 'avoid', 'busy', 'goals', 'activity'];

export const VERSION = 4; // raise this when an older open page could lose something by saving

export async function dump(db, people) {
  const parts = [];
  for (const t of TABLES) {
    const rows = await db.all(t === 'activity' ? 'SELECT * FROM (SELECT * FROM activity ORDER BY id DESC LIMIT 200) ORDER BY id' : `SELECT * FROM ${t} ORDER BY rowid`);
    parts.push(`${JSON.stringify(t)}: [${rows.map((r) => `\n${JSON.stringify(r)}`).join(',')}]`);
  }
  return `{"version": ${VERSION}, "people": ${JSON.stringify(people)}, "tables": {\n${parts.join(',\n')}\n}}\n`;
}

export async function restore(db, tables) {
  for (const t of TABLES) {
    const known = (await db.all(`PRAGMA table_info(${t})`)).map((c) => c.name);
    for (const row of tables[t] ?? []) {
      const keys = known.filter((k) => row[k] !== undefined);
      await db.run(`INSERT INTO ${t} (${keys.join(', ')}) VALUES (${keys.map(() => '?').join(', ')})`, ...keys.map((k) => row[k]));
    }
  }
}
