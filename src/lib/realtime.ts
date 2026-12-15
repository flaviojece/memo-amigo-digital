/**
 * Nome de canal realtime único por instância.
 *
 * O supabase-js devolve o canal já existente quando o nome se repete. Se ele
 * já estiver inscrito, chamar `.on()` de novo lança "cannot add
 * postgres_changes callbacks ... after subscribe()" e derruba a tela inteira.
 * Isso acontece quando o mesmo hook/componente monta duas vezes.
 */
export function uniqueChannelName(base: string): string {
  const suffix =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  return `${base}:${suffix}`;
}
