import React, { useEffect, useState } from 'react';
import { api, getToken, setToken } from './api.js';
import LoginView from './components/LoginView.jsx';
import AdminDashboard from './components/AdminDashboard.jsx';
import OwnerDashboard from './components/OwnerDashboard.jsx';

export default function App() {
  const [user, setUser] = useState(null);
  const [checking, setChecking] = useState(true);

  useEffect(() => {
    const token = getToken();
    if (!token) {
      setChecking(false);
      return;
    }
    api('/api/auth/me')
      .then((data) => setUser(data.user))
      .catch(() => setToken(null))
      .finally(() => setChecking(false));
  }, []);

  function handleLogout() {
    setToken(null);
    setUser(null);
  }

  function handleUserUpdate(nextUser, nextToken) {
    if (nextToken) setToken(nextToken);
    setUser(nextUser);
  }

  if (checking) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 text-sm text-slate-500">
        Loading Multi-Business WhatsApp SaaS...
      </div>
    );
  }

  if (!user) {
    return <LoginView onLogin={(u) => setUser(u)} />;
  }

  if (user.role === 'admin') {
    return <AdminDashboard user={user} onLogout={handleLogout} onUserUpdate={handleUserUpdate} />;
  }

  return <OwnerDashboard user={user} onLogout={handleLogout} />;
}
