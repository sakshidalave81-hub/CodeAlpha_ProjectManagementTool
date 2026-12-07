const $ = (id) => document.getElementById(id);
let mode = 'login', currentUser = null, currentProject = null, currentTask = null, projectMembers = [];

async function api(url, options = {}) {
  const response = await fetch(url, { ...options, headers: { 'Content-Type': 'application/json', ...(options.headers || {}) } });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || 'Something went wrong.');
  return data;
}
function toast(message) {
  $('toast').textContent = message; $('toast').classList.add('show');
  setTimeout(() => $('toast').classList.remove('show'), 2300);
}
function setMode(next) {
  mode = next;
  document.querySelectorAll('.tab').forEach(b => b.classList.toggle('active', b.dataset.mode === mode));
  $('name-label').classList.toggle('hidden', mode !== 'register');
  $('auth-title').textContent = mode === 'login' ? 'Welcome back' : 'Create your account';
  $('auth-subtitle').textContent = mode === 'login' ? 'Log in to continue to your workspace.' : 'Join your team and start organizing work.';
  $('auth-submit').textContent = mode === 'login' ? 'Login' : 'Create account';
  $('auth-message').textContent = '';
}
document.querySelectorAll('.tab').forEach(b => b.addEventListener('click', () => setMode(b.dataset.mode)));

$('auth-form').addEventListener('submit', async e => {
  e.preventDefault();
  try {
    const body = { email: $('email').value, password: $('password').value };
    if (mode === 'register') body.name = $('name').value;
    const result = await api('/api/' + (mode === 'login' ? 'login' : 'register'), { method: 'POST', body: JSON.stringify(body) });
    currentUser = result.user; showApp();
  } catch (err) { $('auth-message').textContent = err.message; }
});

async function init() {
  try { const data = await api('/api/me'); if (data.user) { currentUser = data.user; showApp(); } } catch {}
}
function showApp() {
  $('auth-view').classList.add('hidden'); $('app-view').classList.remove('hidden');
  $('user-area').innerHTML = `<span>Hi, ${escapeHtml(currentUser.name)}</span><button class="secondary" id="logout-btn">Logout</button>`;
  $('logout-btn').onclick = async () => { await api('/api/logout', { method: 'POST' }); currentUser = null; $('app-view').classList.add('hidden'); $('auth-view').classList.remove('hidden'); $('user-area').innerHTML = ''; };
  $('project-detail').classList.add('hidden'); $('project-list').classList.remove('hidden'); loadProjects();
}
function escapeHtml(value) { return String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
async function loadProjects() {
  const projects = await api('/api/projects');
  $('project-list').innerHTML = projects.length ? projects.map(p => `<article class="project-card" data-id="${p.id}"><div class="project-icon">▦</div><h3>${escapeHtml(p.name)}</h3><p>${escapeHtml(p.description || 'No description added yet.')}</p><div class="project-meta">${p.task_count} tasks · Owner: ${escapeHtml(p.owner_name)}</div></article>`).join('') : '<div class="empty">No projects yet. Create your first project to get started.</div>';
  document.querySelectorAll('.project-card').forEach(card => card.onclick = () => openProject(Number(card.dataset.id)));
}
$('new-project-btn').onclick = () => { $('project-form').reset(); $('project-dialog').showModal(); };
$('project-form').addEventListener('submit', async e => {
  e.preventDefault();
  try { await api('/api/projects', { method:'POST', body:JSON.stringify({ name:$('project-name').value, description:$('project-desc').value }) }); $('project-dialog').close(); toast('Project created!'); loadProjects(); }
  catch(err) { toast(err.message); }
});
async function openProject(id) {
  const data = await api('/api/projects/' + id);
  currentProject = data.project; projectMembers = data.members;
  $('project-list').classList.add('hidden'); $('project-detail').classList.remove('hidden');
  $('project-title').textContent = currentProject.name; $('project-description').textContent = currentProject.description || 'Project workspace';
  $('member-list').innerHTML = data.members.map(m => `<span class="member-chip">${escapeHtml(m.name)}</span>`).join('');
  const users = await api('/api/users');
  $('member-select').innerHTML = '<option value="">Choose user...</option>' + users.filter(u => !data.members.some(m => m.id === u.id)).map(u => `<option value="${u.id}">${escapeHtml(u.name)} (${escapeHtml(u.email)})</option>`).join('');
  $('task-assignee').innerHTML = '<option value="">Unassigned</option>' + data.members.map(m => `<option value="${m.id}">${escapeHtml(m.name)}</option>`).join('');
  renderTasks(data.tasks);
}
function renderTasks(tasks) {
  const groups = { 'To Do':$('todo-list'), 'In Progress':$('progress-list'), 'Completed':$('completed-list') };
  Object.values(groups).forEach(el => el.innerHTML = '');
  const counts = { 'To Do':0, 'In Progress':0, 'Completed':0 };
  tasks.forEach(t => {
    counts[t.status]++;
    const card = document.createElement('article'); card.className = 'task-card';
    card.innerHTML = `<h5>${escapeHtml(t.title)}</h5><p>${escapeHtml(t.description || 'No description')}</p><div class="task-foot"><span>Assigned: ${escapeHtml(t.assignee_name || 'Unassigned')}</span><span>${t.due_date ? 'Due: '+escapeHtml(t.due_date) : ''}</span></div>
    <div class="task-actions"><select aria-label="Change task status" data-task="${t.id}"><option ${t.status==='To Do'?'selected':''}>To Do</option><option ${t.status==='In Progress'?'selected':''}>In Progress</option><option ${t.status==='Completed'?'selected':''}>Completed</option></select><button class="tiny-btn" data-comments="${t.id}">Comments</button><button class="tiny-btn delete-btn" data-delete="${t.id}">×</button></div>`;
    groups[t.status].appendChild(card);
  });
  Object.entries(counts).forEach(([s,n]) => $(s==='To Do'?'count-todo':s==='In Progress'?'count-progress':'count-completed').textContent=n);
  Object.entries(groups).forEach(([status,el]) => { if (!el.children.length) el.innerHTML = '<p class="muted" style="font-size:12px">No tasks here</p>'; });
  document.querySelectorAll('[data-task]').forEach(sel => sel.onchange = async () => { await api('/api/tasks/'+sel.dataset.task,{method:'PATCH',body:JSON.stringify({status:sel.value})}); toast('Task status updated'); refreshProject(); });
  document.querySelectorAll('[data-comments]').forEach(btn => btn.onclick = () => openComments(Number(btn.dataset.comments), tasks.find(t=>t.id===Number(btn.dataset.comments)).title));
  document.querySelectorAll('[data-delete]').forEach(btn => btn.onclick = async () => { if(confirm('Delete this task?')) { await api('/api/tasks/'+btn.dataset.delete,{method:'DELETE'}); toast('Task deleted'); refreshProject(); } });
}
async function refreshProject() { const data = await api('/api/projects/'+currentProject.id); renderTasks(data.tasks); }
$('back-btn').onclick = () => { currentProject=null; $('project-detail').classList.add('hidden'); $('project-list').classList.remove('hidden'); loadProjects(); };
$('new-task-btn').onclick = () => { $('task-form').reset(); $('task-dialog').showModal(); };
$('task-form').addEventListener('submit', async e => {
  e.preventDefault();
  try {
    await api(`/api/projects/${currentProject.id}/tasks`,{method:'POST',body:JSON.stringify({title:$('task-title').value,description:$('task-desc').value,assignedTo:$('task-assignee').value,dueDate:$('task-due').value})});
    $('task-dialog').close(); toast('Task added!'); refreshProject();
  } catch(err) { toast(err.message); }
});
$('add-member-btn').onclick = async () => {
  const userId = $('member-select').value;
  if (!userId) return toast('Choose a user first.');
  try { await api(`/api/projects/${currentProject.id}/members`,{method:'POST',body:JSON.stringify({userId})}); toast('Member added!'); openProject(currentProject.id); }
  catch(err) { toast(err.message); }
};
async function openComments(taskId,title) {
  currentTask = taskId; $('comments-title').textContent = title + ' – Discussion';
  $('comments-dialog').showModal(); await loadComments();
}
async function loadComments() {
  const comments = await api('/api/tasks/'+currentTask+'/comments');
  $('comments-list').innerHTML = comments.length ? comments.map(c=>`<div class="comment"><b>${escapeHtml(c.name)}</b>${escapeHtml(c.comment)}<br><span>${escapeHtml(c.created_at)}</span></div>`).join('') : '<p class="muted">No comments yet. Start the discussion.</p>';
}
$('comment-form').addEventListener('submit', async e => {
  e.preventDefault();
  try { await api('/api/tasks/'+currentTask+'/comments',{method:'POST',body:JSON.stringify({comment:$('comment-input').value})}); $('comment-input').value=''; await loadComments(); }
  catch(err) { toast(err.message); }
});
$('close-comments').onclick = () => $('comments-dialog').close();
init();
