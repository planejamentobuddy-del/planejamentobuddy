-- =============================================================================
-- MIGRAÇÃO: Orçamentos Compartilhados em Tempo Real (Supabase)
-- Data: 2026-12-01
-- Descrição: Cria a tabela public.budgets com RLS e Realtime para que todos os
--            usuários da equipe visualizem e editem os mesmos orçamentos de obra.
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.budgets (
    id                      TEXT        PRIMARY KEY,
    project_id              TEXT,
    title                   TEXT        NOT NULL,
    client_name             TEXT        NOT NULL DEFAULT '',
    location                TEXT        NOT NULL DEFAULT '',
    total_area              NUMERIC     DEFAULT 0,
    date_base               TEXT        NOT NULL DEFAULT '',
    status                  TEXT        NOT NULL DEFAULT 'draft',
    bdi_config              JSONB       NOT NULL DEFAULT '{}'::jsonb,
    stages                  JSONB       NOT NULL DEFAULT '[]'::jsonb,
    disbursement_schedule   JSONB,
    proposal_meta           JSONB,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Índices de performance
CREATE INDEX IF NOT EXISTS idx_budgets_project_id ON public.budgets(project_id);
CREATE INDEX IF NOT EXISTS idx_budgets_updated_at ON public.budgets(updated_at DESC);

-- Habilitar Row Level Security (RLS)
ALTER TABLE public.budgets ENABLE ROW LEVEL SECURITY;

-- Políticas de acesso (mesmo padrão do Catálogo compartilhado da equipe)
DROP POLICY IF EXISTS "budgets_authenticated_all" ON public.budgets;
CREATE POLICY "budgets_authenticated_all"
    ON public.budgets
    FOR ALL
    TO authenticated
    USING (true)
    WITH CHECK (true);

DROP POLICY IF EXISTS "budgets_anon_all" ON public.budgets;
CREATE POLICY "budgets_anon_all"
    ON public.budgets
    FOR ALL
    TO anon
    USING (true)
    WITH CHECK (true);

-- Habilitar Realtime para atualização instantânea entre todos os usuários
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_publication_tables
        WHERE pubname = 'supabase_realtime'
        AND schemaname = 'public'
        AND tablename = 'budgets'
    ) THEN
        ALTER PUBLICATION supabase_realtime ADD TABLE public.budgets;
    END IF;
END $$;
