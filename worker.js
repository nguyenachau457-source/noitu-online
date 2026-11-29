export default {
 async fetch(request, env) {
  const url = new URL(request.url);


  // Public room chat: text-only messages stored in D1.
  if (url.pathname === "/api/room/messages" && request.method === "GET") {
   try {
    await env.DB.prepare("CREATE TABLE IF NOT EXISTS public_chat_messages (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, message TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)").run();
    const after = Math.max(0, Math.floor(Number(url.searchParams.get("after")) || 0));
    let results;
    if (after > 0) {
     const data = await env.DB.prepare("SELECT id, name, message, created_at FROM public_chat_messages WHERE id > ? ORDER BY id ASC LIMIT 100").bind(after).all();
     results = data.results || [];
    } else {
     const data = await env.DB.prepare("SELECT id, name, message, created_at FROM public_chat_messages ORDER BY id DESC LIMIT 50").all();
     results = (data.results || []).reverse();
    }
    return Response.json({ messages: results }, { headers: { "Cache-Control": "no-store" } });
   } catch (error) {
    console.error("Public chat read error:", error);
    return Response.json({ error: "Phòng chat chưa kết nối được D1." }, { status: 503 });
   }
  }
  if (url.pathname === "/api/room/send" && request.method === "POST") {
   try {
    const body = await request.json();
    const name = String(body.name || "Khách").trim().replace(/\\s+/g, " ").slice(0, 20);
    const message = String(body.message || "").trim();
    if (!name || !message) return Response.json({ error: "Tên và tin nhắn không được để trống." }, { status: 400 });
    if (message.length > 300) return Response.json({ error: "Tin nhắn tối đa 300 ký tự." }, { status: 400 });
    await env.DB.prepare("CREATE TABLE IF NOT EXISTS public_chat_messages (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, message TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)").run();
    const saved = await env.DB.prepare("INSERT INTO public_chat_messages (name, message) VALUES (?, ?) RETURNING id, name, message, created_at").bind(name, message).first();
    return Response.json({ ok: true, message: saved }, { headers: { "Cache-Control": "no-store" } });
   } catch (error) {
    console.error("Public chat send error:", error);
    return Response.json({ error: "Không gửi được tin nhắn. Hãy thử lại." }, { status: 503 });
   }
  }

  if (url.pathname === "/api/chat" && request.method === "POST") {
   try {
    const body = await request.json();
    const messages = Array.isArray(body.messages) ? body.messages.slice(-12) : [];
    const clean = messages.filter(m => ["user", "assistant"].includes(m?.role) && typeof m.content === "string")
      .map(m => ({ role: m.role, content: m.content.slice(0, 1000) }));
    if (!clean.length || clean[clean.length - 1].role !== "user") {
     return Response.json({ error: "Tin nhắn không hợp lệ." }, { status: 400 });
    }
    const result = await env.AI.run("@cf/meta/llama-3.1-8b-instruct-fast", {
     messages: [
      { role: "system", content: `Bạn là bot AI của website Nối Từ Online. QUY TẮC XƯNG HÔ BẮT BUỘC: luôn xưng là "tao" và gọi người dùng là "mày" hoặc "thằng cu" khi hợp ngữ cảnh. Tuyệt đối không tự xưng "tôi", "mình", "em" và không gọi người dùng là "bạn", trừ khi đang trích dẫn lời người khác. Ví dụ phong cách: Người dùng: Chào. Bot: Gì đấy thằng cu, có gì hỏi tao à? Người dùng: Giúp tao với. Bot: Rồi, nói nghe xem, vụ gì? Người dùng: Mày biết câu này không? Bot: Đưa đây tao xem nào. Nói tiếng Việt đời thường, tự nhiên, ngắn gọn, lanh, hài hước, hơi bướng và cà khịa vui; thay đổi cách diễn đạt, đừng lặp một câu. Không xúc phạm nặng, không miệt thị, không gây hấn thật. Khi người dùng cần giúp đỡ nghiêm túc thì trả lời tử tế và rõ ràng nhưng vẫn giữ cách xưng hô tao-mày. Nhớ nội dung các tin nhắn gần đây, trả lời đúng trọng tâm, hỏi lại khi chưa rõ và thừa nhận khi không biết. Có thể giải thích luật nối từ, gợi ý cách chơi và trò chuyện thông thường. Không khẳng định có thể thay đổi điểm hoặc dữ liệu tài khoản. Không yêu cầu mật khẩu, địa chỉ, số điện thoại hay thông tin riêng tư.` },
      ...clean
     ],
     max_tokens: 350
    });
    return Response.json({ reply: String(result?.response || "Mình chưa nghĩ ra câu trả lời. Bạn hỏi lại nhé!") });
   } catch (error) {
    console.error("Workers AI /api/chat error:", error);
    return Response.json({ error: "AI chưa sẵn sàng. Hãy kiểm tra Logs trong Cloudflare." }, { status: 503 });
   }
  }
  if (url.pathname === "/api/player/rename" && request.method === "POST") {
   try {
    const body = await request.json();
    const oldName = String(body.oldName || "").trim().replace(/\\s+/g, " ").slice(0, 20);
    const newName = String(body.newName || "").trim().replace(/\\s+/g, " ").slice(0, 20);
    if (!oldName || !newName) return Response.json({ error: "Tên không hợp lệ." }, { status: 400 });
    if (oldName === newName) return Response.json({ ok: true, renamed: false });
    await env.DB.prepare("CREATE TABLE IF NOT EXISTS match_sessions (match_id TEXT PRIMARY KEY, name TEXT NOT NULL, difficulty TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'active', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, finished_at TEXT)").run();
    const existing = await env.DB.prepare("SELECT name FROM players WHERE name = ?").bind(newName).first();
    if (existing) return Response.json({ error: "Tên này đã có người sử dụng. Hãy chọn tên khác." }, { status: 409 });
    await env.DB.batch([
     env.DB.prepare("UPDATE players SET name = ?, updated_at = CURRENT_TIMESTAMP WHERE name = ?").bind(newName, oldName),
     env.DB.prepare("UPDATE match_sessions SET name = ? WHERE name = ? AND status = 'active'").bind(newName, oldName)
    ]);
    return Response.json({ ok: true, renamed: true });
   } catch (error) {
    console.error("Player rename error:", error);
    return Response.json({ error: "Không thể đổi tên lúc này. Hãy thử lại." }, { status: 503 });
   }
  }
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
     env.DB.prepare("INSERT INTO players (name, points, wins, updated_at) SELECT name, MAX(0, CASE difficulty WHEN 'easy' THEN CASE WHEN ? = 1 THEN 2 ELSE -2 END WHEN 'medium' THEN CASE WHEN ? = 1 THEN 6 ELSE -6 END WHEN 'hard' THEN CASE WHEN ? = 1 THEN 15 ELSE -15 END ELSE 0 END), CASE WHEN ? = 1 THEN 1 ELSE 0 END, CURRENT_TIMESTAMP FROM match_sessions WHERE match_id = ? AND status = 'active' GROUP BY name ON CONFLICT(name) DO UPDATE SET points = MAX(0, players.points + excluded.points), wins = players.wins + excluded.wins, updated_at = CURRENT_TIMESTAMP").bind(won ? 1 : 0, won ? 1 : 0, won ? 1 : 0, won ? 1 : 0, matchId),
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
