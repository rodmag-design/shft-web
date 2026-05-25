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
- Supabase (auth + banco relacional com RLS)

## Estrutura
- `src/App.tsx`: fluxo onboarding + tabs + telas
- `src/store/useAppStore.ts`: estado global e ações

## Login com Google (Supabase)

1. Crie um projeto no Supabase.
2. Em Authentication > Providers, habilite Google.
3. Configure a URL de callback no Google Cloud:
   - `https://<PROJECT_REF>.supabase.co/auth/v1/callback`
4. Rode o SQL de estrutura completa de dados:
   - arquivo [`supabase.sql`](./supabase.sql)
5. Crie `.env` a partir de `.env.example`:
   - `VITE_SUPABASE_URL=...`
   - `VITE_SUPABASE_ANON_KEY=...`
6. Suba o app com `npm run dev`.

O app só libera o conteúdo após login. O papel do usuário (`admin`/`user`) vem da tabela `profiles`.
- `src/utils/calculations.ts`: fórmulas de negócio
- `src/types/domain.ts`: tipos de domínio

## Estrutura de dados (Supabase)

Tabelas criadas no `supabase.sql`:
- `profiles`: perfil principal do usuário (1:1 com `auth.users`)
- `financial_settings`: configuração financeira base (1:1)
- `goals`: objetivos financeiros (1:N)
- `shifts`: plantões registrados (1:N)
- `simulations`: histórico de simulações (1:N, opcional)

Todas as tabelas acima possuem RLS por `auth.uid() = user_id`.

## Repositórios (frontend)

Repositórios prontos para integração com as telas:
- `src/repositories/profileRepository.ts`
- `src/repositories/financialSettingsRepository.ts`
- `src/repositories/goalsRepository.ts`
- `src/repositories/shiftsRepository.ts`
- `src/repositories/simulationsRepository.ts`

Tipos de banco:
- `src/types/database.ts`
