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
  if (url.pathname === "/api/result" && request.method === "POST") {
   try {
    const body = await request.json();
    const name = String(body.name || "").trim().replace(/\s+/g, " ").slice(0, 20);
    const difficulty = String(body.difficulty || "");
    const won = body.won === true;
    const rewards = { easy: { win: 3, lose: -2 }, medium: { win: 5, lose: -6 }, hard: { win: 10, lose: -15 } };
    if (!name) return Response.json({ error: "Tên không hợp lệ." }, { status: 400 });
    if (!Object.prototype.hasOwnProperty.call(rewards, difficulty)) return Response.json({ error: "Độ khó không hợp lệ." }, { status: 400 });
    const points = rewards[difficulty][won ? "win" : "lose"];
    const wins = won ? 1 : 0;
    await env.DB.prepare(
     "INSERT INTO players (name, points, wins, updated_at) VALUES (?, MAX(0, ?), ?, CURRENT_TIMESTAMP) ON CONFLICT(name) DO UPDATE SET points = MAX(0, points + excluded.points), wins = wins + excluded.wins, updated_at = CURRENT_TIMESTAMP"
    ).bind(name, points, wins).run();
    return Response.json({ ok: true, points, wins });
   } catch (error) {
    return Response.json({ error: "Không thể lưu điểm." }, { status: 503 });
   }
  }
  if (url.pathname === "/api/win" && request.method === "POST") {
   try {
    const body = await request.json();
    const name = String(body.name || "").trim().replace(/\s+/g, " ").slice(0, 20);
    if (!name) return Response.json({ error: "Tên không hợp lệ." }, { status: 400 });
    await env.DB.prepare(
     "INSERT INTO players (name, points, wins, updated_at) VALUES (?, 10, 1, CURRENT_TIMESTAMP) ON CONFLICT(name) DO UPDATE SET points = points + 10, wins = wins + 1, updated_at = CURRENT_TIMESTAMP"
    ).bind(name).run();
    return Response.json({ ok: true });
   } catch (error) {
    return Response.json({ error: "Không thể lưu điểm." }, { status: 503 });
   }
  }
  return env.ASSETS.fetch(request);
 }
};
