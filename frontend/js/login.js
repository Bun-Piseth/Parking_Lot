// login.js

// Decorative hero grid on the left panel of the auth screen.
(function buildHeroGrid() {
  const grid = document.getElementById('heroGrid');
  if (!grid) return;
  const pattern = [
    'off','on','on','res','on','off','on','on',
    'on','on','off','on','on','on','res','on',
    'res','on','on','off','on','on','on','on',
    'on','off','on','on','res','on','off','on',
  ];
  pattern.forEach((state) => {
    const cell = document.createElement('div');
    cell.className = `cell ${state}`;
    grid.appendChild(cell);
  });
})();

// If already logged in, skip straight to the dashboard.
(async function checkExistingSession() {
  if (!getToken()) return;
  try {
    await api('/auth/me');
    window.location.href = 'dashboard.html';
  } catch (_) {
    setToken(null);
  }
})();

// ---- tab switching -------------------------------------------------
const tabLogin = document.getElementById('tabLogin');
const tabRegister = document.getElementById('tabRegister');
const loginForm = document.getElementById('loginForm');
const registerForm = document.getElementById('registerForm');

tabLogin.addEventListener('click', () => {
  tabLogin.classList.add('active');
  tabRegister.classList.remove('active');
  loginForm.classList.remove('hidden');
  registerForm.classList.add('hidden');
});
tabRegister.addEventListener('click', () => {
  tabRegister.classList.add('active');
  tabLogin.classList.remove('active');
  registerForm.classList.remove('hidden');
  loginForm.classList.add('hidden');
});

// ---- login -----------------------------------------------------------
document.getElementById('loginFormEl').addEventListener('submit', async (e) => {
  e.preventDefault();
  const errorBox = document.getElementById('loginError');
  errorBox.classList.add('hidden');
  const submitBtn = document.getElementById('loginSubmit');
  submitBtn.disabled = true;
  submitBtn.textContent = 'Signing in…';

  try {
    const email = document.getElementById('loginEmail').value.trim();
    const password = document.getElementById('loginPassword').value;
    const data = await api('/auth/login', { method: 'POST', body: { email, password } });
    setToken(data.token);
    window.location.href = 'dashboard.html';
  } catch (err) {
    errorBox.textContent = err.message;
    errorBox.classList.remove('hidden');
  } finally {
    submitBtn.disabled = false;
    submitBtn.textContent = 'Sign in';
  }
});

// ---- register --------------------------------------------------------
document.getElementById('registerFormEl').addEventListener('submit', async (e) => {
  e.preventDefault();
  const errorBox = document.getElementById('registerError');
  errorBox.classList.add('hidden');
  const submitBtn = document.getElementById('registerSubmit');
  submitBtn.disabled = true;
  submitBtn.textContent = 'Creating account…';

  try {
    const full_name = document.getElementById('regName').value.trim();
    const email = document.getElementById('regEmail').value.trim();
    const university_id = document.getElementById('regId').value.trim();
    const role = document.getElementById('regRole').value;
    const password = document.getElementById('regPassword').value;

    await api('/auth/register', { method: 'POST', body: { full_name, email, university_id, role, password } });

    // Auto sign-in after registering.
    const data = await api('/auth/login', { method: 'POST', body: { email, password } });
    setToken(data.token);
    window.location.href = 'dashboard.html';
  } catch (err) {
    errorBox.textContent = err.message;
    errorBox.classList.remove('hidden');
  } finally {
    submitBtn.disabled = false;
    submitBtn.textContent = 'Create account';
  }
});
