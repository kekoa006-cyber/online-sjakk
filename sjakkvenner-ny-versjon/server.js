const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const { Pool } = require("pg");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const cookieParser = require("cookie-parser");
const { Chess } = require("chess.js");

const app = express();
const server = http.createServer(app);
const io = new Server(server);
const PORT = process.env.PORT || 3000;
const JWT_SECRET = process.env.JWT_SECRET;
if (!process.env.DATABASE_URL || !JWT_SECRET) {
  console.error("Set DATABASE_URL and JWT_SECRET in Render environment variables.");
  process.exit(1);
}
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_URL.includes("localhost") ? false : { rejectUnauthorized: false }
});

app.use(express.json({ limit: "20kb" }));
app.use(cookieParser());
app.use(express.static("public"));

function tokenFrom(req) {
  return req.cookies?.sjakk_token || "";
}
function auth(req, res, next) {
  try {
    const data = jwt.verify(tokenFrom(req), JWT_SECRET);
    req.user = { id: data.id, username: data.username };
    next();
  } catch {
    res.status(401).json({ error: "Du må logge inn først." });
  }
}
async function initDb() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      id SERIAL PRIMARY KEY,
      username VARCHAR(18) UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      created_at TIMESTAMPTZ DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS friend_requests (
      id SERIAL PRIMARY KEY,
      from_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
      to_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
      status VARCHAR(12) DEFAULT 'pending',
      created_at TIMESTAMPTZ DEFAULT NOW(),
      UNIQUE(from_id,to_id)
    );
    CREATE TABLE IF NOT EXISTS friendships (
      user_a INTEGER REFERENCES users(id) ON DELETE CASCADE,
      user_b INTEGER REFERENCES users(id) ON DELETE CASCADE,
      created_at TIMESTAMPTZ DEFAULT NOW(),
      PRIMARY KEY(user_a,user_b),
      CHECK(user_a < user_b)
    );
  `);
}
function setToken(res, user) {
  const token = jwt.sign({ id: user.id, username: user.username }, JWT_SECRET, { expiresIn: "14d" });
  res.cookie("sjakk_token", token, {
    httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production",
    maxAge: 14 * 24 * 60 * 60 * 1000
  });
}
app.post("/api/register", async (req,res) => {
  try {
    const username = String(req.body.username || "").trim().toLowerCase();
    const password = String(req.body.password || "");
    if (!/^[a-z0-9_]{3,18}$/.test(username)) return res.status(400).json({error:"Brukernavn må være 3–18 tegn: små bokstaver, tall eller _."});
    if (password.length < 8) return res.status(400).json({error:"Passordet må ha minst 8 tegn."});
    const hash = await bcrypt.hash(password, 12);
    const result = await pool.query("INSERT INTO users(username,password_hash) VALUES($1,$2) RETURNING id,username", [username,hash]);
    setToken(res,result.rows[0]);
    res.json({user:result.rows[0]});
  } catch(e) {
    res.status(e.code === "23505" ? 409 : 500).json({error:e.code === "23505" ? "Brukernavnet er allerede tatt." : "Kunne ikke opprette konto."});
  }
});
app.post("/api/login", async (req,res) => {
  const username = String(req.body.username || "").trim().toLowerCase();
  const result = await pool.query("SELECT id,username,password_hash FROM users WHERE username=$1",[username]);
  if (!result.rowCount || !(await bcrypt.compare(String(req.body.password || ""), result.rows[0].password_hash)))
    return res.status(401).json({error:"Feil brukernavn eller passord."});
  const user = {id:result.rows[0].id,username:result.rows[0].username};
  setToken(res,user); res.json({user});
});
app.post("/api/logout",(req,res)=>{res.clearCookie("sjakk_token");res.json({ok:true});});
app.get("/api/me",auth,(req,res)=>res.json({user:req.user}));
app.get("/api/friends",auth,async(req,res)=>{
  const r=await pool.query(`
    SELECT u.id,u.username FROM friendships f JOIN users u
    ON u.id=CASE WHEN f.user_a=$1 THEN f.user_b ELSE f.user_a END
    WHERE f.user_a=$1 OR f.user_b=$1 ORDER BY u.username`,[req.user.id]);
  res.json({friends:r.rows});
});
app.get("/api/requests",auth,async(req,res)=>{
  const r=await pool.query(`SELECT fr.id,u.username FROM friend_requests fr JOIN users u ON u.id=fr.from_id
    WHERE fr.to_id=$1 AND fr.status='pending' ORDER BY fr.created_at DESC`,[req.user.id]);
  res.json({requests:r.rows});
});
app.post("/api/friends/request",auth,async(req,res)=>{
  const name=String(req.body.username||"").trim().toLowerCase();
  const found=await pool.query("SELECT id,username FROM users WHERE username=$1",[name]);
  if(!found.rowCount) return res.status(404).json({error:"Fant ikke brukeren."});
  const other=found.rows[0];
  if(other.id===req.user.id) return res.status(400).json({error:"Du kan ikke legge til deg selv."});
  const a=Math.min(req.user.id,other.id), b=Math.max(req.user.id,other.id);
  const existing=await pool.query("SELECT 1 FROM friendships WHERE user_a=$1 AND user_b=$2",[a,b]);
  if(existing.rowCount) return res.status(409).json({error:"Dere er allerede venner."});
  try {
    await pool.query("INSERT INTO friend_requests(from_id,to_id) VALUES($1,$2)",[req.user.id,other.id]);
    res.json({message:"Venneforespørsel sendt til @"+other.username+"."});
  } catch { res.status(409).json({error:"Forespørselen finnes allerede."}); }
});
app.post("/api/friends/accept",auth,async(req,res)=>{
  const id=Number(req.body.requestId);
  const c=await pool.connect();
  try {
    await c.query("BEGIN");
    const q=await c.query("SELECT * FROM friend_requests WHERE id=$1 AND to_id=$2 AND status='pending' FOR UPDATE",[id,req.user.id]);
    if(!q.rowCount) throw new Error("Forespørselen finnes ikke lenger.");
    const from=q.rows[0].from_id, a=Math.min(from,req.user.id), b=Math.max(from,req.user.id);
    await c.query("INSERT INTO friendships(user_a,user_b) VALUES($1,$2) ON CONFLICT DO NOTHING",[a,b]);
    await c.query("UPDATE friend_requests SET status='accepted' WHERE id=$1",[id]);
    await c.query("COMMIT"); res.json({ok:true});
  } catch(e) { await c.query("ROLLBACK"); res.status(400).json({error:e.message}); }
  finally { c.release(); }
});

const online = new Map();
const games = new Map();
function getSocketUser(socket) {
  try {
    const raw=socket.handshake.headers.cookie||"";
    const match=raw.match(/(?:^|;\\s*)sjakk_token=([^;]+)/);
    if(!match) return null;
    const d=jwt.verify(decodeURIComponent(match[1]),JWT_SECRET);
    return {id:d.id,username:d.username};
  } catch { return null; }
}
io.use((socket,next)=>{const u=getSocketUser(socket);if(!u)return next(new Error("Logg inn først"));socket.user=u;next();});
function emitPresence(){io.emit("presence",[...online.values()].map(x=>x.username));}
function sendGame(game){for(const id of game.players) io.to(id).emit("game:update",{
  fen:game.chess.fen(),turn:game.chess.turn(),players:game.seats,
  status:game.chess.isGameOver() ? (game.chess.isCheckmate() ? "Sjakkmatt!" : "Partiet er remis.") : (game.chess.isCheck() ? "Sjakk!" : "Spillet pågår"),
  history:game.chess.history(),result:game.chess.isGameOver() ? (game.chess.isCheckmate() ? (game.chess.turn()==="w"?"Svart vant!":"Hvit vant!") : "Remis") : ""
});}
io.on("connection",socket=>{
  const user=socket.user;
  online.set(user.id,{socketId:socket.id,username:user.username});
  emitPresence();
  socket.emit("presence",[...online.values()].map(x=>x.username));
  socket.on("game:invite",async({username}={})=>{
    const target=await pool.query("SELECT id,username FROM users WHERE username=$1",[String(username||"").toLowerCase()]);
    if(!target.rowCount || !online.has(target.rows[0].id)) return socket.emit("notice","Vennen er ikke pålogget akkurat nå.");
    const a=Math.min(user.id,target.rows[0].id),b=Math.max(user.id,target.rows[0].id);
    const f=await pool.query("SELECT 1 FROM friendships WHERE user_a=$1 AND user_b=$2",[a,b]);
    if(!f.rowCount) return socket.emit("notice","Dere må være venner før du kan invitere.");
    const id="match_"+Date.now()+"_"+Math.random().toString(36).slice(2,7);
    const opponent=online.get(target.rows[0].id);
    io.to(opponent.socketId).emit("game:incoming",{from:user.username,gameId:id});
    socket.emit("notice","Invitasjon sendt til @"+target.rows[0].username+".");
    games.set(id,{players:[socket.id],seats:{w:user.username,b:target.rows[0].username},chess:new Chess(),inviter:user.id,invitee:target.rows[0].id,accepted:false});
  });
  socket.on("game:accept",({gameId}={})=>{
    const g=games.get(gameId);
    if(!g || g.invitee!==user.id || g.accepted) return;
    g.players.push(socket.id);g.accepted=true;socket.join(gameId);
    const first=io.sockets.sockets.get(g.players[0]);if(first)first.join(gameId);
    g.players.forEach(id=>io.to(id).emit("game:started",{gameId,youAre:id===g.players[0]?"w":"b",players:g.seats}));
    sendGame(g);
  });
  socket.on("game:move",({gameId,from,to,promotion}={})=>{
    const g=games.get(gameId);if(!g||!g.accepted||!g.players.includes(socket.id))return;
    const color=g.players[0]===socket.id?"w":"b";
    if(g.chess.turn()!==color)return;
    try{g.chess.move({from,to,promotion:promotion||"q"});sendGame(g);}catch{socket.emit("notice","Ulovlig trekk.");}
  });
  socket.on("disconnect",()=>{
    if(online.get(user.id)?.socketId===socket.id)online.delete(user.id);
    emitPresence();
    for(const [id,g] of games){if(g.players.includes(socket.id)){g.players.forEach(sid=>io.to(sid).emit("notice","Motspilleren koblet fra."));games.delete(id);}}
  });
});
(async()=>{try{await initDb();server.listen(PORT,()=>console.log("Sjakkvenner kjører på port "+PORT));}catch(e){console.error(e);process.exit(1);}})();
