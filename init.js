import { query } from './db.js';
import dotenv from 'dotenv';
import bcrypt from 'bcryptjs';
dotenv.config();

async function run() {
  await query(`
    create table if not exists classes(
      id serial primary key,
      name text unique not null,
      active boolean default false
    );
    create table if not exists users(
      id serial primary key,
      username text unique not null,
      passhash text not null,
      role text not null check (role in ('admin','student')),
      class_id int references classes(id),
      created_at timestamptz default now()
    );
    create table if not exists characters(
      id serial primary key,
      name text not null,
      image_url text
    );
    create table if not exists levels(
      id serial primary key,
      level int not null,
      xp_threshold int not null
    );
    create table if not exists missions(
      id serial primary key,
      title text not null,
      xp int not null default 0,
      image_url text,
      allow_upload boolean default false
    );
    create table if not exists bonuscards(
      id serial primary key,
      title text not null,
      xp_cost int not null,
      image_url text
    );
    create table if not exists student_state(
      id serial primary key,
      user_id int unique references users(id) on delete cascade,
      character_id int references characters(id),
      traits jsonb default '[]'::jsonb,
      items jsonb default '[]'::jsonb,
      xp int not null default 0
    );
    create table if not exists xp_transactions(
      id serial primary key,
      user_id int references users(id) on delete cascade,
      amount int not null,
      reason text,
      mission_id int references missions(id),
      created_at timestamptz default now()
    );
    create table if not exists uploads(
      id serial primary key,
      user_id int references users(id) on delete cascade,
      mission_id int references missions(id),
      filename text,
      url text,
      created_at timestamptz default now()
    );
  `);

  // default class (if none)
  const cls = await query("select id from classes limit 1");
  let classId = cls.rowCount ? cls.rows[0].id : (await query("insert into classes(name, active) values($1,true) returning id", ['Klasse 9X'])).rows[0].id;

  // default levels if empty
  const lv = await query("select 1 from levels limit 1");
  if (!lv.rowCount) {
    const thresholds = [0, 50, 120, 200, 300, 450, 650];
    for (let i=0;i<thresholds.length;i++) {
      await query("insert into levels(level, xp_threshold) values($1,$2)", [i, thresholds[i]]);
    }
  }

  // create admin if missing
  const adminUser = process.env.ADMIN_USER || 'admin';
  const adminPass = process.env.ADMIN_PASS || 'admin';
  const ex = await query('select id from users where username=$1', [adminUser]);
  if (!ex.rowCount) {
    const hash = await bcrypt.hash(adminPass, 10);
    await query('insert into users(username, passhash, role, class_id) values ($1,$2,$3,$4)', [adminUser, hash, 'admin', classId]);
    console.log('Admin user created:', adminUser);
  } else {
    console.log('Admin user exists:', adminUser);
  }

  console.log('DB init done.');
  process.exit(0);
}

run().catch(e=>{console.error(e); process.exit(1);});
