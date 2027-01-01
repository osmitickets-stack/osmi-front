import { Search } from "lucide-react";

export function CatalogSearch({ query = "", category }: { query?: string; category?: string }) {
  return (
    <form action="/events" method="get" role="search" aria-label="Buscar en la cartelera"
      className="flex w-full min-w-0 items-center gap-2 rounded-2xl border border-white/15 bg-[#100a1e] p-1.5 pl-3.5 focus-within:border-primary/70">
      <Search size={18} aria-hidden="true" className="shrink-0 text-[#cabbda]" />
      {category && <input type="hidden" name="category" value={category} />}
      <input type="search" name="search" aria-label="Buscar eventos, artistas o lugares"
        defaultValue={query} maxLength={120} placeholder="Eventos, artistas o lugares"
        className="min-h-11 min-w-0 flex-1 bg-transparent px-1.5 text-base text-white outline-none placeholder:text-[#b6a9c4]" />
      <button type="submit" className="min-h-11 shrink-0 rounded-xl bg-primary px-3.5 text-sm font-bold text-[#16051a] hover:bg-[#ff8be9] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent sm:px-5">
        Buscar
      </button>
    </form>
  );
}
