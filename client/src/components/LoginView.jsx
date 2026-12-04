import React, { useState } from 'react';
import { ArrowRight, ShieldCheck, MessageSquare, Clock } from 'lucide-react';
import { api, setToken } from '../api.js';

const REMEMBER_STORAGE_KEY = 'royaal_saved_credentials';

function readSavedCredentials() {
  try {
    const raw = localStorage.getItem(REMEMBER_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed.email === 'string' && typeof parsed.password === 'string') {
      return parsed;
    }
  } catch {
    // Ignore storage read errors
  }
  return null;
}

export default function LoginView({ onLogin }) {
  const initialSaved = readSavedCredentials();
  const [email, setEmail] = useState(initialSaved?.email || '');
  const [password, setPassword] = useState(initialSaved?.password || '');
  const [rememberMe, setRememberMe] = useState(Boolean(initialSaved));
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const data = await api('/api/auth/login', {
        method: 'POST',
        body: { email, password }
      });
      if (rememberMe) {
        try {
          localStorage.setItem(REMEMBER_STORAGE_KEY, JSON.stringify({ email, password }));
        } catch {
          // Ignore storage write errors
        }
      } else {
        try {
          localStorage.removeItem(REMEMBER_STORAGE_KEY);
        } catch {
          // Ignore storage errors
        }
      }
      setToken(data.token);
      onLogin(data.user, data.tenant);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen flex flex-col lg:grid lg:grid-cols-12 bg-[#F6F6F3]">
      {/* Mobile compact dark header hero */}
      <div className="lg:hidden bg-black text-white px-6 pt-6 pb-9 rounded-b-3xl">
        <img
          src="/royaal-logo.jpg"
          alt="Royaal Tech"
          className="w-full max-w-[190px] mx-auto rounded-2xl mb-4 object-cover border border-white/10"
        />
        <h1 className="text-xl font-semibold tracking-tight leading-snug text-center text-white">
          Business Automation Tool.
        </h1>
        <div className="grid grid-cols-3 gap-2 mt-4">
          <div className="rounded-xl bg-white/5 border border-white/10 p-2.5 text-center">
            <ShieldCheck className="w-4 h-4 text-cyan-400 mx-auto mb-1" />
            <div className="text-[10px] text-neutral-300 font-medium">Multi-Tenant</div>
          </div>
          <div className="rounded-xl bg-white/5 border border-white/10 p-2.5 text-center">
            <MessageSquare className="w-4 h-4 text-cyan-400 mx-auto mb-1" />
            <div className="text-[10px] text-neutral-300 font-medium">WhatsApp Web</div>
          </div>
          <div className="rounded-xl bg-white/5 border border-white/10 p-2.5 text-center">
            <Clock className="w-4 h-4 text-cyan-400 mx-auto mb-1" />
            <div className="text-[10px] text-neutral-300 font-medium">6 AM Auto</div>
          </div>
        </div>
      </div>

      {/* Desktop left architectural column */}
      <div className="hidden lg:flex lg:col-span-5 bg-black text-white p-10 flex-col justify-between border-r border-neutral-800">
        <div className="space-y-4">
          <img
            src="/royaal-logo.jpg"
            alt="Royaal Tech"
            className="w-full max-w-[220px] rounded-2xl object-cover border border-white/10 shadow-md"
          />
        </div>

        <div className="space-y-6 max-w-sm">
          <h1 className="text-3xl font-semibold tracking-tight leading-[1.15] text-slate-100">
            Business Automation Tool.
          </h1>
          <div className="border-t border-slate-800 pt-5 space-y-3 text-xs text-slate-400 font-mono">
            <div className="flex items-center justify-between">
              <span>TENANT ISOLATION</span>
              <span className="text-cyan-400">PER-SHOP QR</span>
            </div>
            <div className="flex items-center justify-between">
              <span>DAILY REMINDER</span>
              <span className="text-slate-200">AUTO IST CRON</span>
            </div>
            <div className="flex items-center justify-between">
              <span>10 PM REPORTS</span>
              <span className="text-slate-200">WHATSAPP WEB</span>
            </div>
          </div>
        </div>

        <div className="text-xs text-slate-500">Royaal Tech · Full-Stack Tech Solutions</div>
      </div>

      {/* Right clean sign-in panel */}
      <div className="flex-1 lg:col-span-7 flex items-start lg:items-center justify-center p-6 sm:p-12 -mt-4 lg:mt-0">
        <div className="w-full max-w-[380px] bg-white lg:bg-transparent p-6 lg:p-0 rounded-2xl lg:rounded-none border border-neutral-200 lg:border-0 shadow-sm lg:shadow-none">
          <h2 className="text-xl sm:text-2xl font-semibold tracking-tight text-[#111214]">Sign in</h2>
          <p className="text-xs sm:text-sm text-neutral-500 mt-1 mb-6">
            Use your super admin or shop owner credentials.
          </p>

          {error && (
            <div className="mb-5 rounded-lg bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs font-medium text-red-700">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-neutral-700 mb-1.5">Email</label>
              <input
                type="email"
                name="username"
                autoComplete="username"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="owner@shop.com"
                className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-neutral-300 text-sm text-[#111214] placeholder:text-neutral-400 focus:outline-none focus:border-[#111214]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-neutral-700 mb-1.5">Password</label>
              <input
                type="password"
                name="password"
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-neutral-300 text-sm text-[#111214] placeholder:text-neutral-400 focus:outline-none focus:border-[#111214]"
              />
            </div>

            <label className="flex items-center gap-2 text-xs text-neutral-700 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={rememberMe}
                onChange={(e) => {
                  const next = e.target.checked;
                  setRememberMe(next);
                  if (!next) {
                    try {
                      localStorage.removeItem(REMEMBER_STORAGE_KEY);
                    } catch {
                      // Ignore storage errors
                    }
                  }
                }}
                className="w-4 h-4 rounded border-neutral-300 accent-[#111214] cursor-pointer"
              />
              <span>Remember username and password</span>
            </label>

            <button
              type="submit"
              disabled={loading}
              className="w-full bg-[#111214] hover:bg-neutral-800 disabled:opacity-50 text-white text-sm font-medium py-3 rounded-xl flex items-center justify-center gap-2 transition cursor-pointer mt-2"
            >
              <span>{loading ? 'Signing in...' : 'Sign In'}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
