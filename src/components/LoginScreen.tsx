import logo from '../../images/logo.svg';

interface LoginScreenProps {
  loading: boolean;
  onGoogleLogin: () => void;
  error: string | null;
}

export function LoginScreen({ loading, onGoogleLogin, error }: LoginScreenProps) {
  return (
    <div className="screen auth-screen">
      <div className="auth-card surface-card">
        <img src={logo} alt="Logo do produto" className="auth-logo" />
        <p className="hero-subtitle">Use sua conta Google para continuar</p>

        {error && <div className="auth-error">{error}</div>}

        <button className="btn-main" onClick={onGoogleLogin} disabled={loading}>
          {loading ? 'Conectando...' : 'Entrar com Google'}
        </button>
      </div>
    </div>
  );
}
