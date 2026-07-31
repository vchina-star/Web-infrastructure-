let mode = 'login';

const tabLogin = document.getElementById('tabLogin');
const tabSignup = document.getElementById('tabSignup');
const submitBtn = document.getElementById('submitBtn');
const pwHint = document.getElementById('pwHint');
const authError = document.getElementById('authError');
const form = document.getElementById('authForm');

function setMode(next) {
  mode = next;
  tabLogin.classList.toggle('active', mode === 'login');
  tabSignup.classList.toggle('active', mode === 'signup');
  submitBtn.textContent = mode === 'login' ? 'Log in' : 'Create account';
  pwHint.textContent = mode === 'signup' ? 'At least 8 characters.' : '';
  authError.classList.add('hidden');
}

tabLogin.addEventListener('click', () => setMode('login'));
tabSignup.addEventListener('click', () => setMode('signup'));

// Already signed in? Skip straight to the dashboard.
api('/api/auth/me').then((user) => {
  if (user) window.location.href = '/dashboard.html';
}).catch(() => {});

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  authError.classList.add('hidden');
  const username = document.getElementById('username').value.trim();
  const password = document.getElementById('password').value;

  try {
    await api(`/api/auth/${mode === 'login' ? 'login' : 'signup'}`, {
      method: 'POST',
      body: { username, password },
    });
    window.location.href = '/dashboard.html';
  } catch (err) {
    authError.textContent = err.message;
    authError.classList.remove('hidden');
  }
});
