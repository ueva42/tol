import express from 'express';
import session from 'express-session';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';
import multer from 'multer';
import bcrypt from 'bcryptjs';
import { query } from './db.js';

dotenv.config();
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = process.env.PORT || 3000;

app.set('view engine','ejs');
app.set('views', path.join(__dirname,'views'));
app.use(express.urlencoded({extended:true}));
app.use(express.json());
app.use('/public', express.static(path.join(__dirname,'public')));

app.use(session({
  secret: process.env.SESSION_SECRET || 'dev_secret',
  resave: false,
  saveUninitialized: false
}));

const storage = multer.diskStorage({
  destination: (req, file, cb)=> cb(null, 'uploads'),
  filename: (req, file, cb)=> cb(null, Date.now() + '-' + file.originalname)
});
const upload = multer({ storage });
app.use('/uploads', express.static(path.join(__dirname,'uploads')));

// --- Helpers ---
function ensure(role) {
  return (req,res,next)=>{
    if(!req.session.user) return res.redirect('/login');
    if(role && req.session.user.role !== role) return res.status(403).send('Forbidden');
    next();
  }
}
async function getActiveClassId(){
  const r = await query('select id from classes where active=true limit 1');
  if (r.rowCount) return r.rows[0].id;
  const ins = await query('insert into classes(name, active) values ($1,true) returning id',['Klasse 9X']);
  return ins.rows[0].id;
}

// --- Auth ---
app.get('/login', (req,res)=> res.render('login',{err:null}));
app.post('/login', async (req,res)=>{
  const { username, password } = req.body;
  const u = await query('select * from users where username=$1',[username]);
  if(!u.rowCount) return res.render('login',{err:'Ungültig'});
  const ok = await bcrypt.compare(password, u.rows[0].passhash);
  if(!ok) return res.render('login',{err:'Ungültig'});
  req.session.user = { id:u.rows[0].id, role:u.rows[0].role, username:u.rows[0].username };
  if (u.rows[0].role==='admin') return res.redirect('/admin');
  return res.redirect('/student');
});
app.post('/logout', (req,res)=>{ req.session.destroy(()=>res.redirect('/login')); });

// --- Admin Dashboard ---
app.get('/admin', ensure('admin'), async (req,res)=>{
  const [classes, students, missions, bonus, chars, levels] = await Promise.all([
    query('select * from classes order by id'),
    query(`select u.id, u.username, u.class_id, coalesce(s.xp,0) as xp 
           from users u left join student_state s on s.user_id=u.id where role='student' order by u.id`),
    query('select * from missions order by id desc'),
    query('select * from bonuscards order by id desc'),
    query('select * from characters order by id desc'),
    query('select * from levels order by xp_threshold')
  ]);
  res.render('admin/index',{classes:classes.rows, students:students.rows, missions:missions.rows, bonus:bonus.rows, chars:chars.rows, levels:levels.rows});
});

// --- Admin: Klassen ---
app.post('/admin/class/create', ensure('admin'), async (req,res)=>{
  const { name } = req.body;
  await query('insert into classes(name, active) values ($1,false) on conflict do nothing',[name]);
  res.redirect('/admin');
});
app.post('/admin/class/activate', ensure('admin'), async (req,res)=>{
  const { id } = req.body;
  await query('update classes set active=false');
  await query('update classes set active=true where id=$1',[id]);
  res.redirect('/admin');
});

// --- Admin: Schüler:innen ---
app.post('/admin/student/create', ensure('admin'), async (req,res)=>{
  const { fullname } = req.body;
  const classId = await getActiveClassId();
  // username from name (simple)
  const uname = fullname.toLowerCase().replace(/[^a-z0-9]/g,'') + Math.floor(100+Math.random()*900);
  const hash = await bcrypt.hash('start123', 10);
  const u = await query('insert into users(username, passhash, role, class_id) values($1,$2,$3,$4) returning id',[uname,hash,'student',classId]);
  await query('insert into student_state(user_id) values($1)',[u.rows[0].id]);
  res.redirect('/admin');
});

// --- Admin: XP-Vergabe ---
app.post('/admin/xp/add', ensure('admin'), async (req,res)=>{
  const { target, amount, mission_id } = req.body; // target = 'all' or comma-separated ids
  const amt = parseInt(amount||'0',10);
  if (!amt && !mission_id) return res.redirect('/admin');
  let ids = [];
  if (target === 'all') {
    const r = await query("select id from users where role='student'");
    ids = r.rows.map(r=>r.id);
  } else {
    ids = (target||'').split(',').map(s=>parseInt(s,10)).filter(Boolean);
  }
  let bonus = 0;
  if (mission_id) {
    const m = await query('select xp from missions where id=$1',[mission_id]);
    bonus = m.rowCount ? m.rows[0].xp : 0;
  }
  for (const id of ids) {
    const total = amt + bonus;
    await query('insert into xp_transactions(user_id, amount, reason, mission_id) values($1,$2,$3,$4)',[id,total,'Vergabe',mission_id||null]);
    await query('update student_state set xp = coalesce(xp,0) + $1 where user_id=$2',[total,id]);
  }
  res.redirect('/admin');
});

// --- Admin: Missionen ---
app.post('/admin/mission/create', ensure('admin'), upload.single('image'), async (req,res)=>{
  const { title, xp, allow_upload } = req.body;
  const url = req.file ? '/uploads/'+req.file.filename : null;
  await query('insert into missions(title,xp,image_url,allow_upload) values($1,$2,$3,$4)',
    [title, parseInt(xp||'0',10), url, allow_upload==='on']);
  res.redirect('/admin');
});

// --- Admin: Bonuskarten ---
app.post('/admin/bonus/create', ensure('admin'), upload.single('image'), async (req,res)=>{
  const { title, xp_cost } = req.body;
  const url = req.file ? '/uploads/'+req.file.filename : null;
  await query('insert into bonuscards(title,xp_cost,image_url) values($1,$2,$3)',
    [title, parseInt(xp_cost||'0',10), url]);
  res.redirect('/admin');
});

// --- Admin: Charaktere ---
app.post('/admin/character/create', ensure('admin'), upload.single('image'), async (req,res)=>{
  const { name } = req.body;
  const url = req.file ? '/uploads/'+req.file.filename : null;
  await query('insert into characters(name,image_url) values($1,$2)',[name,url]);
  res.redirect('/admin');
});

// --- Admin: Levels ---
app.post('/admin/level/create', ensure('admin'), async (req,res)=>{
  const { level, xp_threshold } = req.body;
  await query('insert into levels(level, xp_threshold) values($1,$2)',[parseInt(level,10), parseInt(xp_threshold,10)]);
  res.redirect('/admin');
});

// --- Student view ---
app.get('/student', ensure(), async (req,res)=>{
  const userId = req.session.user.id;
  // assign character + traits/items if first login
  const st = await query('select * from student_state where user_id=$1',[userId]);
  if (!st.rowCount) await query('insert into student_state(user_id) values($1)',[userId]);
  let state = st.rowCount ? st.rows[0] : (await query('select * from student_state where user_id=$1',[userId])).rows[0];

  if (!state.character_id) {
    const chars = await query('select id from characters order by random() limit 1');
    const charId = chars.rowCount ? chars.rows[0].id : null;
    const traits = [];
    const items = [];
    const TRAITS = ['mutig','klug','schnell','gelassen','neugierig','ehrgeizig','kreativ','teamfähig','hilfsbereit','zäh','listig','aufmerksam','beständig','forsch','vorsichtig','freundlich','ruhig','leidenschaftlich','tapfer','witzig'];
    const ITEMS = ['Kompass','Fackel','Zauberbuch','Amulett','Seil','Schlüssel','Trank','Pergament','Feder','Kristall','Dolch','Schild','Stiefel','Mantel','Ring','Beutel','Hammer','Flöte','Karte','Pfeife'];
    while (traits.length<3):
        pass
  {
    const TRAITS = ['mutig','klug','schnell','gelassen','neugierig','ehrgeizig','kreativ','teamfähig','hilfsbereit','zäh','listig','aufmerksam','beständig','forsch','vorsichtig','freundlich','ruhig','leidenschaftlich','tapfer','witzig'];
    const ITEMS = ['Kompass','Fackel','Zauberbuch','Amulett','Seil','Schlüssel','Trank','Pergament','Feder','Kristall','Dolch','Schild','Stiefel','Mantel','Ring','Beutel','Hammer','Flöte','Karte','Pfeife'];
    function pickThree(arr) {
      const a=[...arr].sort(()=>Math.random()-0.5);
      return a.slice(0,3);
    }
    const traits = pickThree(TRAITS);
    const items = pickThree(ITEMS);
    await query('update student_state set character_id=$1, traits=$2::jsonb, items=$3::jsonb where user_id=$4',
      [charId, JSON.stringify(traits), JSON.stringify(items), userId]);
    state = (await query('select * from student_state where user_id=$1',[userId])).rows[0];
  }
  // compute level
  const lv = await query('select * from levels order by xp_threshold');
  let currentLevel = 0;
  for (const L of lv.rows) if (state.xp >= L.xp_threshold) currentLevel = L.level;
  const next = lv.rows.find(L => L.xp_threshold > state.xp);
  const progressMax = next ? next.xp_threshold - (lv.rows.find(L=>L.level===currentLevel)?.xp_threshold||0) : 1;
  const progressVal = state.xp - (lv.rows.find(L=>L.level===currentLevel)?.xp_threshold||0);

  const missions = await query('select * from missions order by id desc');
  const bonus = await query('select * from bonuscards order by xp_cost');
  const ch = state.character_id ? (await query('select * from characters where id=$1',[state.character_id])).rows[0] : null;
  const uploads = await query('select * from uploads where user_id=$1 order by created_at desc',[userId]);

  res.render('student/index',{
    user:req.session.user, state, level:currentLevel, missions:missions.rows, bonus:bonus.rows, ch, progressVal, progressMax, uploads:uploads.rows
  });
});

app.post('/student/upload', ensure(), upload.single('image'), async (req,res)=>{
  const { mission_id } = req.body;
  const url = req.file ? '/uploads/'+req.file.filename : null;
  await query('insert into uploads(user_id, mission_id, filename, url) values($1,$2,$3,$4)',
    [req.session.user.id, mission_id||null, req.file?.originalname||null, url]);
  res.redirect('/student');
});

// --- Home redirect
app.get('/', (req,res)=> res.redirect('/login'));

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`tol listening on port ${PORT}`));

