export default {
 async fetch(request, env) {
  const url = new URL(request.url);
  if (url.pathname === "/api/leaderboard" && request.method === "GET") {
   try {
    const { results } = await env.DB.prepare(
     "SELECT name, points, wins FROM players ORDER BY points DESC, wins DESC, name COLLATE NOCASE ASC LIMIT 100"
    ).all();
    return Response.json(results || []);
   } catch (error) {
    return Response.json({ error: "Database chưa được khởi tạo." }, { status: 503 });
   }
  }
  if (url.pathname === "/api/match/start" && request.method === "POST") {
   try {
    const body = await request.json();
    const name = String(body.name || "").trim().replace(/\s+/g, " ").slice(0, 20);
    const difficulty = String(body.difficulty || "");
    if (!name) return Response.json({ error: "Tên không hợp lệ." }, { status: 400 });
    if (!["easy", "medium", "hard"].includes(difficulty)) return Response.json({ error: "Độ khó không hợp lệ." }, { status: 400 });
    await env.DB.prepare("CREATE TABLE IF NOT EXISTS match_sessions (match_id TEXT PRIMARY KEY, name TEXT NOT NULL, difficulty TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'active', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, finished_at TEXT)").run();
    const matchId = crypto.randomUUID();
    await env.DB.batch([
     env.DB.prepare("INSERT INTO players (name, points, wins, updated_at) SELECT name, MAX(0, SUM(CASE difficulty WHEN 'easy' THEN -2 WHEN 'medium' THEN -6 WHEN 'hard' THEN -15 ELSE 0 END)), 0, CURRENT_TIMESTAMP FROM match_sessions WHERE name = ? AND status = 'active' GROUP BY name ON CONFLICT(name) DO UPDATE SET points = MAX(0, players.points + excluded.points), updated_at = CURRENT_TIMESTAMP").bind(name),
     env.DB.prepare("UPDATE match_sessions SET status = 'finished', finished_at = CURRENT_TIMESTAMP WHERE name = ? AND status = 'active'").bind(name),
     env.DB.prepare("INSERT INTO match_sessions (match_id, name, difficulty, status) VALUES (?, ?, ?, 'active')").bind(matchId, name, difficulty)
    ]);
    return Response.json({ ok: true, matchId });
   } catch (error) {
    return Response.json({ error: "Không thể tạo trận đấu trên máy chủ." }, { status: 503 });
   }
  }
  if (url.pathname === "/api/match/finish" && request.method === "POST") {
   try {
    const body = await request.json();
    const matchId = String(body.matchId || "").trim().slice(0, 80);
    const won = body.won === true;
    if (!matchId) return Response.json({ error: "Mã trận không hợp lệ." }, { status: 400 });
    await env.DB.prepare("CREATE TABLE IF NOT EXISTS match_sessions (match_id TEXT PRIMARY KEY, name TEXT NOT NULL, difficulty TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'active', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, finished_at TEXT)").run();
    const results = await env.DB.batch([
     env.DB.prepare("INSERT INTO players (name, points, wins, updated_at) SELECT name, MAX(0, CASE difficulty WHEN 'easy' THEN CASE WHEN ? = 1 THEN 3 ELSE -2 END WHEN 'medium' THEN CASE WHEN ? = 1 THEN 5 ELSE -6 END WHEN 'hard' THEN CASE WHEN ? = 1 THEN 10 ELSE -15 END ELSE 0 END), CASE WHEN ? = 1 THEN 1 ELSE 0 END, CURRENT_TIMESTAMP FROM match_sessions WHERE match_id = ? AND status = 'active' GROUP BY name ON CONFLICT(name) DO UPDATE SET points = MAX(0, players.points + excluded.points), wins = players.wins + excluded.wins, updated_at = CURRENT_TIMESTAMP").bind(won ? 1 : 0, won ? 1 : 0, won ? 1 : 0, won ? 1 : 0, matchId),
     env.DB.prepare("UPDATE match_sessions SET status = 'finished', finished_at = CURRENT_TIMESTAMP WHERE match_id = ? AND status = 'active'").bind(matchId)
    ]);
    return Response.json({ ok: true, applied: Number(results?.[0]?.meta?.changes || 0) > 0 });
   } catch (error) {
    return Response.json({ error: "Không thể kết thúc trận đấu." }, { status: 503 });
   }
  }
  if ((url.pathname === "/api/result" || url.pathname === "/api/win") && request.method === "POST") {
   return Response.json({ error: "Vui lòng cập nhật phiên bản trò chơi mới." }, { status: 410 });
  }
  return env.ASSETS.fetch(request);
 }
};
