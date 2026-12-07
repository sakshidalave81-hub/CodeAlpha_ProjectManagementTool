const express = require('express');
const session = require('express-session');
const bcrypt = require('bcryptjs');
const db = require('./src/database');

const app = express();
const PORT = 3002;

app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(session({
  secret: 'codealpha-project-tool-local-secret',
  resave: false,
  saveUninitialized: false,
  cookie: { httpOnly: true, sameSite: 'lax' }
}));
app.use(express.static('public'));

function auth(req, res, next) {
  if (!req.session.user) return res.status(401).json({ error: 'Please log in first.' });
  next();
}
function isMember(projectId, userId) {
  return !!db.prepare('SELECT 1 FROM project_members WHERE project_id=? AND user_id=?').get(projectId, userId);
}

app.post('/api/register', (req, res) => {
  const { name, email, password } = req.body;
  if (!name || !email || !password || password.length < 6)
    return res.status(400).json({ error: 'Enter name, email and password (minimum 6 characters).' });
  try {
    const hash = bcrypt.hashSync(password, 10);
    const result = db.prepare('INSERT INTO users (name,email,password) VALUES (?,?,?)').run(name.trim(), email.trim().toLowerCase(), hash);
    req.session.user = { id: result.lastInsertRowid, name: name.trim(), email: email.trim().toLowerCase() };
    res.json({ user: req.session.user });
  } catch {
    res.status(409).json({ error: 'This email is already registered.' });
  }
});

app.post('/api/login', (req, res) => {
  const user = db.prepare('SELECT * FROM users WHERE email=?').get((req.body.email || '').trim().toLowerCase());
  if (!user || !bcrypt.compareSync(req.body.password || '', user.password))
    return res.status(401).json({ error: 'Invalid email or password.' });
  req.session.user = { id: user.id, name: user.name, email: user.email };
  res.json({ user: req.session.user });
});

app.post('/api/logout', auth, (req, res) => req.session.destroy(() => res.json({ message: 'Logged out.' })));
app.get('/api/me', (req, res) => res.json({ user: req.session.user || null }));

app.get('/api/users', auth, (req, res) => {
  const users = db.prepare('SELECT id,name,email FROM users ORDER BY name').all();
  res.json(users);
});

app.get('/api/projects', auth, (req, res) => {
  const projects = db.prepare(`
    SELECT p.*, u.name AS owner_name,
    (SELECT COUNT(*) FROM tasks t WHERE t.project_id=p.id) AS task_count
    FROM projects p JOIN project_members pm ON pm.project_id=p.id
    JOIN users u ON u.id=p.owner_id
    WHERE pm.user_id=? ORDER BY p.id DESC
  `).all(req.session.user.id);
  res.json(projects);
});

app.post('/api/projects', auth, (req, res) => {
  const name = (req.body.name || '').trim();
  if (!name) return res.status(400).json({ error: 'Project name is required.' });
  const create = db.transaction(() => {
    const result = db.prepare('INSERT INTO projects (name,description,owner_id) VALUES (?,?,?)')
      .run(name, (req.body.description || '').trim(), req.session.user.id);
    db.prepare('INSERT INTO project_members (project_id,user_id) VALUES (?,?)').run(result.lastInsertRowid, req.session.user.id);
    return result.lastInsertRowid;
  });
  res.json({ id: create() });
});

app.post('/api/projects/:id/members', auth, (req, res) => {
  const projectId = Number(req.params.id);
  if (!isMember(projectId, req.session.user.id)) return res.status(403).json({ error: 'You are not a project member.' });
  const userId = Number(req.body.userId);
  if (!db.prepare('SELECT id FROM users WHERE id=?').get(userId)) return res.status(404).json({ error: 'User not found.' });
  try {
    db.prepare('INSERT INTO project_members (project_id,user_id) VALUES (?,?)').run(projectId, userId);
    res.json({ message: 'Member added.' });
  } catch {
    res.status(409).json({ error: 'This user is already a member.' });
  }
});

app.get('/api/projects/:id', auth, (req, res) => {
  const id = Number(req.params.id);
  if (!isMember(id, req.session.user.id)) return res.status(403).json({ error: 'Project not found or access denied.' });
  const project = db.prepare('SELECT * FROM projects WHERE id=?').get(id);
  const members = db.prepare(`SELECT u.id,u.name,u.email FROM users u JOIN project_members pm ON pm.user_id=u.id WHERE pm.project_id=?`).all(id);
  const tasks = db.prepare(`SELECT t.*, u.name AS assignee_name FROM tasks t LEFT JOIN users u ON u.id=t.assigned_to WHERE t.project_id=? ORDER BY t.id DESC`).all(id);
  res.json({ project, members, tasks });
});

app.post('/api/projects/:id/tasks', auth, (req, res) => {
  const projectId = Number(req.params.id);
  if (!isMember(projectId, req.session.user.id)) return res.status(403).json({ error: 'Access denied.' });
  const title = (req.body.title || '').trim();
  if (!title) return res.status(400).json({ error: 'Task title is required.' });
  const assigned = req.body.assignedTo ? Number(req.body.assignedTo) : null;
  if (assigned && !isMember(projectId, assigned)) return res.status(400).json({ error: 'Assignee must be a project member.' });
  const result = db.prepare('INSERT INTO tasks (project_id,title,description,assigned_to,due_date) VALUES (?,?,?,?,?)')
    .run(projectId, title, (req.body.description || '').trim(), assigned, req.body.dueDate || '');
  res.json({ id: result.lastInsertRowid });
});

app.patch('/api/tasks/:id', auth, (req, res) => {
  const task = db.prepare('SELECT * FROM tasks WHERE id=?').get(Number(req.params.id));
  if (!task || !isMember(task.project_id, req.session.user.id)) return res.status(404).json({ error: 'Task not found.' });
  const allowed = ['To Do', 'In Progress', 'Completed'];
  const status = req.body.status;
  if (!allowed.includes(status)) return res.status(400).json({ error: 'Invalid task status.' });
  db.prepare('UPDATE tasks SET status=? WHERE id=?').run(status, task.id);
  res.json({ message: 'Task updated.' });
});

app.delete('/api/tasks/:id', auth, (req, res) => {
  const task = db.prepare('SELECT * FROM tasks WHERE id=?').get(Number(req.params.id));
  if (!task || !isMember(task.project_id, req.session.user.id)) return res.status(404).json({ error: 'Task not found.' });
  db.prepare('DELETE FROM tasks WHERE id=?').run(task.id);
  res.json({ message: 'Task deleted.' });
});

app.get('/api/tasks/:id/comments', auth, (req, res) => {
  const task = db.prepare('SELECT * FROM tasks WHERE id=?').get(Number(req.params.id));
  if (!task || !isMember(task.project_id, req.session.user.id)) return res.status(404).json({ error: 'Task not found.' });
  const comments = db.prepare(`SELECT c.*,u.name FROM comments c JOIN users u ON u.id=c.user_id WHERE c.task_id=? ORDER BY c.id`).all(task.id);
  res.json(comments);
});

app.post('/api/tasks/:id/comments', auth, (req, res) => {
  const task = db.prepare('SELECT * FROM tasks WHERE id=?').get(Number(req.params.id));
  const comment = (req.body.comment || '').trim();
  if (!task || !isMember(task.project_id, req.session.user.id)) return res.status(404).json({ error: 'Task not found.' });
  if (!comment) return res.status(400).json({ error: 'Comment cannot be empty.' });
  db.prepare('INSERT INTO comments (task_id,user_id,comment) VALUES (?,?,?)').run(task.id, req.session.user.id, comment);
  res.json({ message: 'Comment added.' });
});

app.listen(PORT, () => console.log(`Project Management Tool running at http://localhost:${PORT}`));
