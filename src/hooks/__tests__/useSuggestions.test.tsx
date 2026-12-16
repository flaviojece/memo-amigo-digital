import { describe, it, expect, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { useSuggestions } from '../useSuggestions';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ReactNode } from 'react';

// Mock do Supabase: query builder encadeável que resolve como uma lista vazia
vi.mock('@/integrations/supabase/client', () => {
  const builder: any = new Proxy(
    {},
    {
      get(_target, prop) {
        if (prop === 'then') {
          return (resolve: (v: unknown) => unknown) => resolve({ data: [], error: null });
        }
        return vi.fn(() => builder);
      },
    }
  );

  const channel: any = {
    on: vi.fn(() => channel),
    subscribe: vi.fn(() => channel),
    unsubscribe: vi.fn(),
  };

  return {
    supabase: {
      from: vi.fn(() => builder),
      channel: vi.fn(() => channel),
      removeChannel: vi.fn(),
      functions: { invoke: vi.fn(() => Promise.resolve({ data: null, error: null })) },
    },
  };
});

// Mock do AuthContext
vi.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({
    user: { id: 'test-user-id' },
  }),
}));

describe('useSuggestions', () => {
  const createWrapper = () => {
    const queryClient = new QueryClient({
      defaultOptions: {
        queries: { retry: false },
      },
    });
    
    function Wrapper({ children }: { children: ReactNode }) {
      return (
        <QueryClientProvider client={queryClient}>
          {children}
        </QueryClientProvider>
      );
    }
    
    return Wrapper;
  };

  it('deve iniciar com loading true', () => {
    const { result } = renderHook(() => useSuggestions(), {
      wrapper: createWrapper(),
    });

    expect(result.current.loading).toBe(true);
  });

  it('deve ter funções de approve e reject definidas', () => {
    const { result } = renderHook(() => useSuggestions(), {
      wrapper: createWrapper(),
    });

    // Verifica se as funções estão definidas
    expect(result.current.approveSuggestion).toBeDefined();
    expect(result.current.rejectSuggestion).toBeDefined();
    expect(typeof result.current.approveSuggestion).toBe('function');
    expect(typeof result.current.rejectSuggestion).toBe('function');
  });

  it('usa um canal realtime próprio para cada instância (evita tela branca)', async () => {
    const { supabase } = await import('@/integrations/supabase/client');
    const channelMock = vi.mocked(supabase.channel);
    channelMock.mockClear();

    renderHook(() => useSuggestions('paciente-1'), { wrapper: createWrapper() });
    renderHook(() => useSuggestions('paciente-1'), { wrapper: createWrapper() });

    const nomes = channelMock.mock.calls.map((call) => call[0]);
    expect(nomes.length).toBeGreaterThanOrEqual(2);
    expect(new Set(nomes).size).toBe(nomes.length);
  });

  describe('aprovar sugestão de novo remédio', () => {
    // Builder por tabela: registra as chamadas e resolve com o resultado dado.
    type Chamada = { tabela: string; metodo: string; args: unknown[] };
    const montarSupabase = (
      sugestao: Record<string, unknown>,
      resultadoInsertRemedio: { error: unknown },
    ) => {
      const chamadas: Chamada[] = [];
      const builder = (tabela: string): any => {
        const proxy: any = new Proxy(
          {},
          {
            get(_t, metodo: string) {
              if (metodo === 'then') {
                const usouInsert = chamadas.some((c) => c.tabela === tabela && c.metodo === 'insert');
                const resultado =
                  tabela === 'medications' && usouInsert
                    ? { data: null, ...resultadoInsertRemedio }
                    : tabela === 'suggestions' && chamadas.some((c) => c.tabela === tabela && c.metodo === 'single')
                      ? { data: sugestao, error: null }
                      : { data: [], error: null };
                return (resolve: (v: unknown) => unknown) => resolve(resultado);
              }
              return (...args: unknown[]) => {
                chamadas.push({ tabela, metodo, args });
                return proxy;
              };
            },
          },
        );
        return proxy;
      };
      return { chamadas, from: (tabela: string) => builder(tabela) };
    };

    const sugestaoDoAnjo = {
      id: 'sug-1',
      type: 'medication_create',
      patient_id: 'paciente-1',
      suggestion_data: {
        name: 'Losartana',
        dosage: '',
        frequency: 'daily',
        start_date: '2026-12-16',
        end_date: '', // o formulário do anjo manda vazio quando não há término
        times: ['08:00'],
        notes: '',
      },
    };

    const aprovar = async (fake: ReturnType<typeof montarSupabase>) => {
      const { supabase } = await import('@/integrations/supabase/client');
      vi.mocked(supabase.from).mockImplementation(fake.from as any);
      const { result } = renderHook(() => useSuggestions(), { wrapper: createWrapper() });
      const ok = await result.current.approveSuggestion('sug-1');
      vi.mocked(supabase.from).mockReset();
      return ok;
    };

    it('grava término vazio como sem término (null), não como texto vazio', async () => {
      const fake = montarSupabase(sugestaoDoAnjo, { error: null });
      expect(await aprovar(fake)).toBe(true);
      const insert = fake.chamadas.find((c) => c.tabela === 'medications' && c.metodo === 'insert');
      expect(insert?.args[0]).toMatchObject({
        name: 'Losartana',
        end_date: null,
        dosage: null,
        notes: null,
        user_id: 'paciente-1',
        times: ['08:00'],
      });
    });

    it('não marca como aprovada se o remédio não foi criado', async () => {
      const fake = montarSupabase(sugestaoDoAnjo, { error: { message: 'invalid input syntax for type date' } });
      expect(await aprovar(fake)).toBe(false);
      const marcouAprovada = fake.chamadas.some((c) => c.tabela === 'suggestions' && c.metodo === 'update');
      expect(marcouAprovada).toBe(false);
    });
  });
});
