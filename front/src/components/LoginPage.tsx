import { useEffect, useState } from 'react';
import { Building2, ShieldCheck } from 'lucide-react';
import { api, setTokens, type AuthUser } from '../lib/api';

interface LoginPageProps {
  onSuccess: (user: AuthUser) => void;
}

const DEMO_ACCOUNTS = [
  {
    label: 'Constructora Andes · Administrador',
    email: 'admin@andes.cl',
    desc: 'Ve todas las obras, planificación, equipo y permisos',
  },
  {
    label: 'Constructora Andes · Jefe de Obra',
    email: 'jefe@andes.cl',
    desc: 'Acceso solo a Conjunto Cordillera',
  },
  {
    label: 'Constructora Litoral · Administrador',
    email: 'admin@litoral.cl',
    desc: 'Otra constructora aislada (Obra Puerto)',
  },
];

export function LoginPage({ onSuccess }: LoginPageProps) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [demo, setDemo] = useState<boolean>();
  useEffect(() => {
    let active = true;
    api.health().then(info => {
      if (!active) return;
      if (info.demo) {
        setEmail(DEMO_ACCOUNTS[0].email);
        setPassword('Destraba2026!');
      }
      setDemo(!!info.demo);
    }).catch(() => { if (active) setDemo(false); });
    return () => { active = false; };
  }, []);

  // Registro nueva constructora
  const [companyName, setCompanyName] = useState('');
  const [customSlug, setCustomSlug] = useState<string | null>(null);
  const companySlug = customSlug ?? companyName
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, 40)
    .replace(/^-|-$/g, '');
  const [fullName, setFullName] = useState('');
  const [initialProjectName, setInitialProjectName] = useState('');

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      if (mode === 'login') {
        const res = await api.login(email, password);
        setTokens(res.accessToken, res.refreshToken);
        onSuccess(res.user);
      } else {
        const res = await api.registerTenant({
          companyName,
          companySlug: companySlug.trim().toLowerCase(),
          fullName,
          email,
          password,
          initialProjectName: initialProjectName || undefined,
        });
        setTokens(res.accessToken, res.refreshToken);
        onSuccess(res.user);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No pudimos iniciar sesión.');
    } finally {
      setLoading(false);
    }
  }

  if (demo === undefined) return <p role="status">Cargando acceso…</p>;
  return (
    <div className="min-h-screen bg-[#F6F5F1] flex flex-col justify-center items-center px-4 py-10">
      <div className="w-full max-w-[440px]">
        <div className="flex items-center gap-3 mb-6">
          <div className="w-10 h-10 rounded-[8px] bg-[#132347] text-[#F1F5F9] flex items-center justify-center">
            <Building2 className="w-5 h-5" strokeWidth={1.75} />
          </div>
          <div>
            <h1 className="text-[22px] font-semibold leading-tight tracking-[-0.015em] text-[#17191C]">
              Destraba
            </h1>
            <p className="text-[13px] text-[#4B525E]">
              Control operativo y preventivo de obras
            </p>
          </div>
        </div>

        <div className="bg-white border border-[#E2E0D8] rounded-[8px] p-6">
          <div className="flex border-b border-[#E2E0D8] mb-5">
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setError(null);
              }}
              className={`flex-1 pb-2.5 text-[14px] font-medium border-b-2 transition-colors ${
                mode === 'login'
                  ? 'border-[#1C3D8C] text-[#1C3D8C]'
                  : 'border-transparent text-[#4B525E] hover:text-[#17191C]'
              }`}
            >
              Ingresar
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('register');
                setEmail('');
                setPassword('');
                setError(null);
              }}
              className={`flex-1 pb-2.5 text-[14px] font-medium border-b-2 transition-colors ${
                mode === 'register'
                  ? 'border-[#1C3D8C] text-[#1C3D8C]'
                  : 'border-transparent text-[#4B525E] hover:text-[#17191C]'
              }`}
            >
              Crear constructora
            </button>
          </div>

          {error && (
            <div role="alert" className="mb-4 px-3.5 py-2.5 rounded-[6px] bg-[#FEF3F2] border border-[#FECDCA] text-[#B42318] text-[13px]">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            {mode === 'register' && (
              <>
                <div>
                  <label className="block text-[13px] font-medium text-[#17191C] mb-1">
                    Nombre de la constructora
                  </label>
                  <input
                    type="text"
                    required
                    value={companyName}
                    onChange={(e) => setCompanyName(e.target.value)}
                    placeholder="Ej. Constructora Pacífico SpA"
                    className="w-full h-10 px-3 rounded-[6px] border border-[#C8C5BA] bg-white text-[15px]"
                  />
                </div>

                <div>
                  <label className="block text-[13px] font-medium text-[#17191C] mb-1">
                    Identificador corto
                  </label>
                  <input
                    type="text"
                    required
                    value={companySlug}
                    onChange={(e) => setCustomSlug(e.target.value)}
                    placeholder="ej. pacifico"
                    className="w-full h-10 px-3 rounded-[6px] border border-[#C8C5BA] bg-white text-[15px] font-numeric"
                  />
                  <p className="text-[11px] text-[#6B7280] mt-1">
                    Código interno único de tu empresa (solo minúsculas, números y guiones).
                  </p>
                </div>

                <div>
                  <label className="block text-[13px] font-medium text-[#17191C] mb-1">
                    Tu nombre completo
                  </label>
                  <input
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Ej. Ana Morales"
                    className="w-full h-10 px-3 rounded-[6px] border border-[#C8C5BA] bg-white text-[15px]"
                  />
                </div>

                <div>
                  <label className="block text-[13px] font-medium text-[#17191C] mb-1">
                    Primera obra (opcional)
                  </label>
                  <input
                    type="text"
                    value={initialProjectName}
                    onChange={(e) => setInitialProjectName(e.target.value)}
                    placeholder="Ej. Edificio Costanera"
                    className="w-full h-10 px-3 rounded-[6px] border border-[#C8C5BA] bg-white text-[15px]"
                  />
                </div>
              </>
            )}

            <div>
              <label className="block text-[13px] font-medium text-[#17191C] mb-1">
                Correo electrónico
              </label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="nombre@constructora.cl"
                className="w-full h-10 px-3 rounded-[6px] border border-[#C8C5BA] bg-white text-[15px]"
              />
            </div>

            <div>
              <label className="block text-[13px] font-medium text-[#17191C] mb-1">
                Contraseña
              </label>
              <input
                type="password"
                required
                minLength={mode === 'register' ? 8 : 6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Mínimo 8 caracteres"
                className="w-full h-10 px-3 rounded-[6px] border border-[#C8C5BA] bg-white text-[15px]"
              />
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full h-10 rounded-[6px] bg-[#1C3D8C] hover:bg-[#153070] text-white font-medium text-[15px] transition-colors disabled:opacity-60"
            >
              {loading
                ? 'Validando...'
                : mode === 'login'
                  ? 'Entrar a mi constructora'
                  : 'Crear constructora y entrar'}
            </button>
          </form>

          {demo && mode === 'login' && (
            <div className="mt-6 pt-5 border-t border-[#E2E0D8]">
              <div className="flex items-center gap-1.5 text-[12px] font-medium text-[#4B525E] mb-2.5">
                <ShieldCheck className="w-4 h-4 text-[#1C3D8C]" strokeWidth={1.75} />
                <span>Cuentas de prueba (clave: Destraba2026!)</span>
              </div>
              <div className="space-y-2">
                {DEMO_ACCOUNTS.map((acc) => (
                  <button
                    key={acc.email}
                    type="button"
                    onClick={() => {
                      setEmail(acc.email);
                      setPassword('Destraba2026!');
                      setError(null);
                    }}
                    className="w-full text-left px-3 py-2 rounded-[6px] border border-[#E2E0D8] bg-[#F6F5F1] hover:bg-[#EFEDE7] transition-colors"
                  >
                    <div className="text-[13px] font-medium text-[#17191C]">{acc.label}</div>
                    <div className="text-[12px] text-[#4B525E]">
                      <span className="font-numeric">{acc.email}</span> · {acc.desc}
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
