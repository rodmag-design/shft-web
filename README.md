# MVP Plantoes Web

Versão web do MVP (sem iOS/Android), com foco em onboarding, home gamificada, metas, simulação e persistência local.

## Rodar localmente

```bash
cd "/Users/rodmag/Documents/MVP Plantoes Web"
npm install
npm run dev
```

Acesse a URL mostrada pelo Vite (normalmente `http://localhost:5173`).

## Stack
- React + TypeScript + Vite
- Zustand
- LocalStorage (persistência)

## Estrutura
- `src/App.tsx`: fluxo onboarding + tabs + telas
- `src/store/useAppStore.ts`: estado global e ações

## Login com Google (Supabase)

1. Crie um projeto no Supabase.
2. Em Authentication > Providers, habilite Google.
3. Configure a URL de callback no Google Cloud:
   - `https://<PROJECT_REF>.supabase.co/auth/v1/callback`
4. Rode o SQL de configuração de perfis:
   - arquivo [`supabase.sql`](./supabase.sql)
5. Crie `.env` a partir de `.env.example`:
   - `VITE_SUPABASE_URL=...`
   - `VITE_SUPABASE_ANON_KEY=...`
6. Suba o app com `npm run dev`.

O app só libera o conteúdo após login. O papel do usuário (`admin`/`user`) vem da tabela `profiles`.
- `src/utils/calculations.ts`: fórmulas de negócio
- `src/types/domain.ts`: tipos de domínio
