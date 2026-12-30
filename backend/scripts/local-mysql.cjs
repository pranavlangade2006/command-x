const { spawn, execFileSync } = require('node:child_process');
const { randomBytes } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const net = require('node:net');
const { setTimeout: wait } = require('node:timers/promises');
const mysql = require('mysql2/promise');

// Only manage the instance created in this package. Never use client defaults.
const host = '127.0.0.1';
const port = 35001;
const dir = path.resolve('.local');
const data = path.join(dir, 'mysql');
const state = path.join(dir, 'instance.json');
const init = path.join(dir, 'bootstrap.sql');
const args = ['--no-defaults', '--datadir=' + data, '--lower-case-table-names=2',
  '--log-error=' + path.join(dir, 'mysql.log'), '--partial-revokes=ON', '--skip-log-bin', '--mysqlx=OFF'];
const secret = () => randomBytes(32).toString('hex');
const writeNew = (file, value) => fs.writeFileSync(file, value, { flag: 'wx', mode: 0o600 });

async function connect(password) {
  const db = await mysql.createConnection({ host, port, user: 'root', password, connectTimeout: 1500,
    serverPublicKey: fs.readFileSync(path.join(data, 'public_key.pem')) });
  const [[row]] = await db.query('SELECT @@datadir AS folder');
  if (path.resolve(row.folder) !== data) {
    await db.end();
    throw new Error('Unexpected MySQL data directory');
  }
  return db;
}

async function main() {
  if (process.env.NODE_ENV && process.env.NODE_ENV !== 'development') {
    throw new Error('Local MySQL is for development only');
  }
  const fresh = !fs.existsSync(state);
  if (process.argv[2] === 'stop') {
    if (fresh) throw new Error('No local instance');
    const db = await connect(JSON.parse(fs.readFileSync(state)).password);
    await db.query('SHUTDOWN');
    await db.end();
    return;
  }

  if (!fresh) {
    try {
      const db = await connect(JSON.parse(fs.readFileSync(state)).password);
      await db.end();
      if (fs.existsSync(init)) fs.unlinkSync(init);
      console.log('Local development MySQL is already running');
      return;
    } catch (error) {
      if (error.code !== 'ECONNREFUSED') throw error;
    }
  }

  if (!fresh && fs.existsSync(init)) throw new Error('Incomplete first start');
  const check = net.createServer();
  await new Promise((resolve, reject) => {
    check.once('error', reject);
    check.listen(port, host, () => check.close(resolve));
  });

  if (fresh) {
    if (['.env', '.env.migration', dir].some(file => fs.existsSync(file))) {
      throw new Error('Existing local files detected. Refusing to initialize');
    }
    fs.mkdirSync(dir, { mode: 0o700 });
    execFileSync('mysqld', [...args, '--initialize-insecure'], { windowsHide: true, stdio: 'ignore' });
    const password = secret();
    const runtime = secret();
    const migration = secret();
    writeNew(state, JSON.stringify({ password }));
    writeNew('.env', [
      'NODE_ENV=development', 'PORT=5001', 'JWT_SECRET=' + secret(), 'FRONTEND_ORIGIN=http://localhost:3000',
      'ALLOW_DEV_DB_WRITES=true', 'MYSQL_PUBLIC_KEY=.local/mysql/public_key.pem',
      'DATABASE_URL=mysql://cx_app:' + runtime + '@' + host + ':' + port + '/command_x_db\n',
    ].join('\n'));
    writeNew('.env.migration', 'MIGRATION_DATABASE_URL=mysql://cx_migrate:' + migration +
      '@' + host + ':' + port + '/command_x_db\n');
    // MySQL executes this file at startup before accepting clients.
    writeNew(init, [
      "ALTER USER 'root'@'localhost' IDENTIFIED BY '" + password + "';",
      'CREATE DATABASE command_x_db CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;',
      "CREATE USER 'cx_app'@'127.0.0.1' IDENTIFIED BY '" + runtime + "';",
      "CREATE USER 'cx_migrate'@'127.0.0.1' IDENTIFIED BY '" + migration + "';",
      "GRANT SELECT, INSERT, UPDATE, DELETE ON command_x_db.* TO 'cx_app'@'127.0.0.1';",
      "GRANT SELECT, INSERT, UPDATE, CREATE, ALTER, INDEX, REFERENCES ON command_x_db.* TO 'cx_migrate'@'127.0.0.1';",
    ].join('\n') + '\n');
  }
  if (!fs.existsSync(path.join(data, 'mysql.ibd'))) throw new Error('Missing data directory');
  if (fresh) args.push('--init-file=' + init);
  const child = spawn('mysqld', [...args, '--bind-address=' + host, '--port=' + port],
    { windowsHide: true, detached: true, stdio: 'ignore' });
  child.unref();
  const { password } = JSON.parse(fs.readFileSync(state));
  for (let i = 0; i < 60 && child.exitCode === null; i++) {
    await wait(500);
    try {
      const db = await connect(password);
      await db.end();
      if (fs.existsSync(init)) fs.unlinkSync(init);
      console.log('Local development MySQL ready on 127.0.0.1:' + port);
      return;
    } catch (error) {
      if (error.code !== 'ECONNREFUSED') throw error;
    }
  }
  throw new Error('Local MySQL startup failed');
}

main().catch(error => {
  console.error('Local MySQL operation failed.', error.code || 'Check local files and MySQL availability.');
  process.exitCode = 1;
});
