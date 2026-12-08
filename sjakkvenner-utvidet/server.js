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
    CREATE TABLE IF NOT EXISTS chat_messages (
      id BIGSERIAL PRIMARY KEY,
      from_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
      to_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
      body VARCHAR(500) NOT NULL,
      created_at TIMESTAMPTZ DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS chat_pair_created ON chat_messages(from_id,to_id,created_at);
    ALTER TABLE users ADD COLUMN IF NOT EXISTS rating INTEGER NOT NULL DEFAULT 1200;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS wins INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS losses INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS draws INTEGER NOT NULL DEFAULT 0;
    CREATE TABLE IF NOT EXISTS game_records (id BIGSERIAL PRIMARY KEY, game_key TEXT UNIQUE NOT NULL, white_id INTEGER REFERENCES users(id) ON DELETE SET NULL, black_id INTEGER REFERENCES users(id) ON DELETE SET NULL, white_name TEXT NOT NULL, black_name TEXT NOT NULL, result TEXT NOT NULL, pgn TEXT NOT NULL DEFAULT '', control TEXT NOT NULL, played_at TIMESTAMPTZ DEFAULT NOW());
    CREATE INDEX IF NOT EXISTS game_records_players ON game_records(white_id,black_id,played_at DESC);
    CREATE TABLE IF NOT EXISTS player_stats (
      user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      rating INTEGER NOT NULL DEFAULT 1200,
      wins INTEGER NOT NULL DEFAULT 0,
      losses INTEGER NOT NULL DEFAULT 0,
      draws INTEGER NOT NULL DEFAULT 0,
      games_played INTEGER NOT NULL DEFAULT 0,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS completed_games (
      id BIGSERIAL PRIMARY KEY,
      white_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      black_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      white_name VARCHAR(18) NOT NULL,
      black_name VARCHAR(18) NOT NULL,
      result VARCHAR(12) NOT NULL,
      reason VARCHAR(80) NOT NULL DEFAULT 'completed',
      time_control VARCHAR(60) NOT NULL,
      pgn TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS completed_games_white ON completed_games(white_id,created_at DESC);
    CREATE INDEX IF NOT EXISTS completed_games_black ON completed_games(black_id,created_at DESC);
    INSERT INTO player_stats(user_id) SELECT id FROM users ON CONFLICT(user_id) DO NOTHING;
  `);
  await pool.query(`INSERT INTO player_stats(user_id) SELECT id FROM users ON CONFLICT(user_id) DO NOTHING`);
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
    await pool.query("INSERT INTO player_stats(user_id) VALUES($1) ON CONFLICT DO NOTHING", [result.rows[0].id]);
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
app.get("/api/profile",auth,async(req,res)=>{
  await pool.query("INSERT INTO player_stats(user_id) VALUES($1) ON CONFLICT DO NOTHING",[req.user.id]);
  const stats=await pool.query(`SELECT u.id,u.username,u.created_at,ps.rating,ps.wins,ps.losses,ps.draws,ps.games_played
    FROM users u JOIN player_stats ps ON ps.user_id=u.id WHERE u.id=$1`,[req.user.id]);
  const recent=await pool.query(`SELECT id,white_name,black_name,result,reason,time_control,created_at
    FROM completed_games WHERE white_id=$1 OR black_id=$1 ORDER BY created_at DESC LIMIT 12`,[req.user.id]);
  res.json({profile:stats.rows[0],recent:recent.rows});
});
app.get("/api/leaderboard",auth,async(req,res)=>{
  const r=await pool.query(`SELECT u.username,ps.rating,ps.wins,ps.losses,ps.draws,ps.games_played
    FROM player_stats ps JOIN users u ON u.id=ps.user_id
    ORDER BY ps.rating DESC,ps.games_played DESC,u.username ASC LIMIT 50`);
  res.json({players:r.rows});
});
app.get("/api/games",auth,async(req,res)=>{
  const r=await pool.query(`SELECT id,white_name,black_name,result,reason,time_control,pgn,created_at
    FROM completed_games WHERE white_id=$1 OR black_id=$1 ORDER BY created_at DESC LIMIT 30`,[req.user.id]);
  res.json({games:r.rows});
});
app.get("/api/puzzle",auth,(req,res)=>{
  const puzzles=[
    {id:1,title:"Dagens nøtt",rating:900,fen:"r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 2 3",solution:["f3g5"],hint:"Se etter en brikke som kan angripe f7."},
    {id:2,title:"Utvikling og taktikk",rating:1000,fen:"rnbqkbnr/pppp1ppp/8/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R b KQkq - 1 2",solution:["b8c6"],hint:"Utvikle en springer og kontroller sentrum."}
  ];
  const day=Math.floor(Date.now()/86400000),p=puzzles[day%puzzles.length];
  res.json({puzzle:p});
});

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


app.get("/api/leaderboard",auth,async(req,res)=>{const r=await pool.query("SELECT username,rating,wins,losses,draws FROM users ORDER BY rating DESC,wins DESC,username ASC LIMIT 50");res.json({players:r.rows});});
app.get("/api/profile/:username",auth,async(req,res)=>{const r=await pool.query("SELECT id,username,rating,wins,losses,draws,created_at FROM users WHERE username=$1",[String(req.params.username||"").toLowerCase()]);if(!r.rowCount)return res.status(404).json({error:"Fant ikke spilleren."});const u=r.rows[0];const games=await pool.query("SELECT id,white_name,black_name,result,control,played_at FROM game_records WHERE white_id=$1 OR black_id=$1 ORDER BY played_at DESC LIMIT 20",[u.id]);res.json({profile:u,games:games.rows});});
app.get("/api/games",auth,async(req,res)=>{const r=await pool.query("SELECT id,white_name,black_name,result,pgn,control,played_at FROM game_records WHERE white_id=$1 OR black_id=$1 ORDER BY played_at DESC LIMIT 30",[req.user.id]);res.json({games:r.rows});});
app.get("/api/chat/:username",auth,async(req,res)=>{
  const name=String(req.params.username||"").toLowerCase();
  const other=await pool.query("SELECT id,username FROM users WHERE username=$1",[name]);
  if(!other.rowCount) return res.status(404).json({error:"Fant ikke brukeren."});
  const a=Math.min(req.user.id,other.rows[0].id),b=Math.max(req.user.id,other.rows[0].id);
  const f=await pool.query("SELECT 1 FROM friendships WHERE user_a=$1 AND user_b=$2",[a,b]);
  if(!f.rowCount) return res.status(403).json({error:"Privat chat er bare tilgjengelig mellom venner."});
  const r=await pool.query(`SELECT m.id,m.body,m.created_at,u.username AS from_username
    FROM chat_messages m JOIN users u ON u.id=m.from_id
    WHERE (m.from_id=$1 AND m.to_id=$2) OR (m.from_id=$2 AND m.to_id=$1)
    ORDER BY m.created_at DESC LIMIT 60`,[req.user.id,other.rows[0].id]);
  res.json({messages:r.rows.reverse(),username:other.rows[0].username});
});
app.post("/api/chat/:username",auth,async(req,res)=>{
  const name=String(req.params.username||"").toLowerCase();
  const body=String(req.body.body||"").trim();
  if(!body || body.length>500) return res.status(400).json({error:"Meldingen må være 1–500 tegn."});
  const other=await pool.query("SELECT id,username FROM users WHERE username=$1",[name]);
  if(!other.rowCount) return res.status(404).json({error:"Fant ikke brukeren."});
  const a=Math.min(req.user.id,other.rows[0].id),b=Math.max(req.user.id,other.rows[0].id);
  const f=await pool.query("SELECT 1 FROM friendships WHERE user_a=$1 AND user_b=$2",[a,b]);
  if(!f.rowCount) return res.status(403).json({error:"Dere må være venner for privat chat."});
  const r=await pool.query(`INSERT INTO chat_messages(from_id,to_id,body) VALUES($1,$2,$3)
    RETURNING id,body,created_at`,[req.user.id,other.rows[0].id,body]);
  const msg={...r.rows[0],from_username:req.user.username};
  const target=online.get(other.rows[0].id);
  if(target) io.to(target.socketId).emit("chat:friend",msg);
  res.json({message:msg});
});




const online = new Map();
const games = new Map();
const queues = new Map();
const TIME_CONTROLS = {
  bullet1:{label:"Bullet · 1 min",seconds:60}, bullet2:{label:"Bullet · 2 min",seconds:120},
  blitz3:{label:"Blitz · 3 min",seconds:180}, blitz5:{label:"Blitz · 5 min",seconds:300},
  rapid10:{label:"Hurtigsjakk · 10 min",seconds:600}, rapid15:{label:"Hurtigsjakk · 15 min",seconds:900},
  untimed:{label:"Vanlig sjakk",seconds:0}
};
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
function currentClocks(g) {
  const c={...g.clocks};
  if(g.startedAt && !g.finished && g.control.seconds) {
    const elapsed=Date.now()-g.startedAt;
    c[g.chess.turn()]=Math.max(0,c[g.chess.turn()]-elapsed);
  }
  return c;
}
async function finishGame(id,g,reason="completed"){
  if(g.saved || !g.finished) return;
  g.saved=true;
  const winner=g.result.includes("Hvit vant")?"w":g.result.includes("Svart vant")?"b":null;
  const result=winner==="w"?"1-0":winner==="b"?"0-1":"1/2-1/2";
  const [whiteId,blackId]=g.userIds;
  const c=await pool.connect();
  try{
    await c.query("BEGIN");
    const q=await c.query("SELECT user_id,rating FROM player_stats WHERE user_id=ANY($1::int[]) FOR UPDATE",[[whiteId,blackId]]);
    const ratings=new Map(q.rows.map(x=>[x.user_id,x.rating]));
    const rw=ratings.get(whiteId)||1200, rb=ratings.get(blackId)||1200;
    const ew=1/(1+Math.pow(10,(rb-rw)/400));
    const sw=result==="1-0"?1:result==="0-1"?0:0.5;
    const delta=Math.round(24*(sw-ew));
    await c.query(`INSERT INTO completed_games(white_id,black_id,white_name,black_name,result,reason,time_control,pgn)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8)`,[whiteId,blackId,g.seats.w,g.seats.b,result,reason,g.control.label,g.chess.pgn()]);
    await c.query(`INSERT INTO player_stats(user_id,rating,games_played,wins,losses,draws)
      VALUES($1,$2,1,$3,$4,$5) ON CONFLICT(user_id) DO UPDATE SET rating=GREATEST(100,player_stats.rating+$6),games_played=player_stats.games_played+1,wins=player_stats.wins+$3,losses=player_stats.losses+$4,draws=player_stats.draws+$5,updated_at=NOW()`,[whiteId,Math.max(100,rw+delta),result==="1-0"?1:0,result==="0-1"?1:0,result==="1/2-1/2"?1:0,delta]);
    const blackDelta=-delta;
    await c.query(`INSERT INTO player_stats(user_id,rating,games_played,wins,losses,draws)
      VALUES($1,$2,1,$3,$4,$5) ON CONFLICT(user_id) DO UPDATE SET rating=GREATEST(100,player_stats.rating+$6),games_played=player_stats.games_played+1,wins=player_stats.wins+$3,losses=player_stats.losses+$4,draws=player_stats.draws+$5,updated_at=NOW()`,[blackId,Math.max(100,rb+blackDelta),result==="0-1"?1:0,result==="1-0"?1:0,result==="1/2-1/2"?1:0,blackDelta]);
    await c.query("COMMIT");
    g.saved=true;
  }catch(e){await c.query("ROLLBACK");g.saved=false;console.error("Kunne ikke lagre parti:",e.message)}finally{c.release()}
}
async function saveFinishedGame(g){
 if(g.saved||!g.finished||!g.started)return;g.saved=true;
 const draw=g.chess.isDraw()||/remis|draw/i.test(g.result||"");
 const winner=/Hvit|White/i.test(g.result||"")?"white":"black";
 const c=await pool.connect();try{await c.query("BEGIN");const exists=await c.query("SELECT 1 FROM game_records WHERE game_key=$1",[g.key]);if(!exists.rowCount){
 const a=await c.query("SELECT rating FROM users WHERE id=$1 FOR UPDATE",[g.userIds[0]]),b=await c.query("SELECT rating FROM users WHERE id=$1 FOR UPDATE",[g.userIds[1]]);
 if(a.rowCount&&b.rowCount){const ra=a.rows[0].rating,rb=b.rows[0].rating,ea=1/(1+Math.pow(10,(rb-ra)/400)),score=draw?.5:winner==="white"?1:0,na=Math.round(ra+24*(score-ea)),nb=Math.round(rb+24*((1-score)-(1-ea)));
 await c.query("UPDATE users SET rating=$1,wins=wins+$2,losses=losses+$3,draws=draws+$4 WHERE id=$5",[na,draw?0:score===1?1:0,draw?0:score===0?1:0,draw?1:0,g.userIds[0]]);
 await c.query("UPDATE users SET rating=$1,wins=wins+$2,losses=losses+$3,draws=draws+$4 WHERE id=$5",[nb,draw?0:score===0?1:0,draw?0:score===1?1:0,draw?1:0,g.userIds[1]]);
 await c.query("INSERT INTO game_records(game_key,white_id,black_id,white_name,black_name,result,pgn,control) VALUES($1,$2,$3,$4,$5,$6,$7,$8)",[g.key,g.userIds[0],g.userIds[1],g.seats.w,g.seats.b,draw?"draw":winner,g.chess.pgn(),g.control.label]);}}
 await c.query("COMMIT");}catch(e){await c.query("ROLLBACK");g.saved=false;console.error("Lagring av parti feilet",e.message);}finally{c.release();}}
function sendGame(g){
  if(g.finished) saveFinishedGame(g);
  const clocks=currentClocks(g);
  for(const id of g.players) io.to(id).emit("game:update",{
    fen:g.chess.fen(),turn:g.chess.turn(),players:g.seats,
    status:g.chess.isGameOver() ? (g.chess.isCheckmate() ? "Sjakkmatt!" : "Partiet er remis.") : (g.chess.isCheck() ? "Sjakk!" : "Spillet pågår"),
    history:g.chess.history(),result:g.result || (g.chess.isGameOver() ? (g.chess.isCheckmate() ? (g.chess.turn()==="w"?"Svart vant!":"Hvit vant!") : "Remis") : ""),
    clocks,control:g.control.label
  });
}
function startGame(id,g) {
  g.started=true;g.startedAt=Date.now();
  g.players.forEach((sid,i)=>{const sock=io.sockets.sockets.get(sid);if(sock)sock.join(id);
    io.to(sid).emit("game:started",{gameId:id,youAre:i===0?"w":"b",players:g.seats,control:g.control.label});});
  sendGame(g);
}
function createGame(a,b,control) {
  const id="match_"+Date.now()+"_"+Math.random().toString(36).slice(2,8);
  const g={key:id,players:[a.socket.id,b.socket.id],userIds:[a.user.id,b.user.id],
    seats:{w:a.user.username,b:b.user.username},chess:new Chess(),
    control,clocks:{w:control.seconds*1000,b:control.seconds*1000},
    started:false,startedAt:null,finished:false,result:""};
  games.set(id,g);startGame(id,g);return id;
}
function leaveQueue(socket) {
  for(const [key,q] of queues) {
    const i=q.findIndex(x=>x.socket.id===socket.id);
    if(i>=0) q.splice(i,1);
    if(!q.length) queues.delete(key);
  }
}
io.on("connection",socket=>{
  const user=socket.user;
  online.set(user.id,{socketId:socket.id,username:user.username});
  emitPresence();socket.emit("presence",[...online.values()].map(x=>x.username));
  socket.on("queue:join",({controlId}={})=>{
    const control=TIME_CONTROLS[controlId];
    if(!control)return socket.emit("notice","Velg en gyldig tidskontroll.");
    leaveQueue(socket);
    const q=queues.get(controlId)||[];
    const opponentIndex=q.findIndex(x=>x.user.id!==user.id && x.socket.connected);
    if(opponentIndex>=0) {
      const opponent=q.splice(opponentIndex,1)[0];if(!q.length)queues.delete(controlId);
      createGame(opponent,{socket,user},control);
      socket.emit("queue:status",{status:"matched"});
      opponent.socket.emit("queue:status",{status:"matched"});
    } else {
      q.push({socket,user});queues.set(controlId,q);
      socket.emit("queue:status",{status:"waiting",label:control.label});
    }
  });
  socket.on("queue:leave",()=>{leaveQueue(socket);socket.emit("queue:status",{status:"left"});});
  socket.on("game:invite",async({username,controlId}={})=>{
    const control=TIME_CONTROLS[controlId]||TIME_CONTROLS.rapid10;
    const target=await pool.query("SELECT id,username FROM users WHERE username=$1",[String(username||"").toLowerCase()]);
    if(!target.rowCount || !online.has(target.rows[0].id)) return socket.emit("notice","Spilleren er ikke pålogget akkurat nå.");
    const a=Math.min(user.id,target.rows[0].id),b=Math.max(user.id,target.rows[0].id);
    const f=await pool.query("SELECT 1 FROM friendships WHERE user_a=$1 AND user_b=$2",[a,b]);
    if(!f.rowCount) return socket.emit("notice","Dere må være venner før du kan invitere direkte.");
    const id="match_"+Date.now()+"_"+Math.random().toString(36).slice(2,7);
    const opponent=online.get(target.rows[0].id);
    io.to(opponent.socketId).emit("game:incoming",{from:user.username,gameId:id,control:control.label});
    socket.emit("notice","Invitasjon sendt til @"+target.rows[0].username+".");
    games.set(id,{key:id,players:[socket.id],userIds:[user.id,target.rows[0].id],seats:{w:user.username,b:target.rows[0].username},
      chess:new Chess(),inviter:user.id,invitee:target.rows[0].id,accepted:false,control,
      clocks:{w:control.seconds*1000,b:control.seconds*1000},started:false,startedAt:null,finished:false,result:""});
  });
  socket.on("game:accept",({gameId}={})=>{
    const g=games.get(gameId);
    if(!g || g.invitee!==user.id || g.accepted)return;
    g.players.push(socket.id);g.accepted=true;startGame(gameId,g);
  });
  socket.on("game:move",({gameId,from,to,promotion}={})=>{
    const g=games.get(gameId);if(!g||!g.started||g.finished||!g.players.includes(socket.id))return;
    const color=g.players[0]===socket.id?"w":"b";
    if(g.chess.turn()!==color)return;
    if(g.control.seconds){
      const elapsed=Date.now()-g.startedAt;
      g.clocks[color]=Math.max(0,g.clocks[color]-elapsed);
      if(g.clocks[color]<=0){g.finished=true;g.result=(color==="w"?"Svart":"Hvit")+" vant på tid.";sendGame(g);finishGame(gameId,g,"time");return;}
    }
    try{
      const moved=g.chess.move({from,to,promotion:promotion||"q"});
      if(!moved)return socket.emit("notice","Ulovlig trekk.");
      g.startedAt=Date.now();
      if(g.chess.isGameOver()){g.finished=true;g.result=g.chess.isCheckmate()?(color==="w"?"Hvit vant!":"Svart vant!"):"Remis";}
      sendGame(g);
      if(g.finished) finishGame(gameId,g,g.chess.isCheckmate()?"checkmate":"draw");
    }catch{socket.emit("notice","Ulovlig trekk.");}
  });
  socket.on("game:resign",({gameId}={})=>{
    const g=games.get(gameId);if(!g||!g.started||g.finished||!g.players.includes(socket.id))return;
    const color=g.players[0]===socket.id?"w":"b";
    g.finished=true;g.result=(color==="w"?"Svart":"Hvit")+" vant fordi motspilleren ga opp.";
    sendGame(g);finishGame(gameId,g,"resignation");
  });
  socket.on("chat:game",({gameId,body}={})=>{
    const g=games.get(gameId),text=String(body||"").trim();
    if(!g||!g.started||!g.players.includes(socket.id)||!text||text.length>300)return;
    const msg={from:user.username,body:text,at:Date.now()};
    g.players.forEach(id=>io.to(id).emit("chat:game",msg));
  });
  socket.on("disconnect",()=>{
    leaveQueue(socket);
    if(online.get(user.id)?.socketId===socket.id)online.delete(user.id);
    emitPresence();
    for(const [id,g] of games){if(g.players.includes(socket.id)){g.players.forEach(sid=>io.to(sid).emit("notice","Motspilleren koblet fra."));games.delete(id);}}
  });
});
setInterval(()=>{
  for(const [id,g] of games){
    if(!g.started||g.finished||!g.control.seconds)continue;
    const c=currentClocks(g);
    if(c[g.chess.turn()]<=0){g.clocks[g.chess.turn()]=0;g.finished=true;g.result=(g.chess.turn()==="w"?"Svart":"Hvit")+" vant på tid.";sendGame(g);finishGame(id,g,"time");}
    else for(const sid of g.players)io.to(sid).emit("game:clock",c);
  }
},500);
(async()=>{try{await initDb();server.listen(PORT,()=>console.log("Sjakkvenner kjører på port "+PORT));}catch(e){console.error(e);process.exit(1);}})();
