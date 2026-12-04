import { useMemo, useState } from 'react';
import { CATALOG_ITEMS, CatalogItem } from './data/catalog';
import { Header } from './components/Header';
import { PosterGrid } from './components/PosterGrid';
import { BottomNav, NavTab } from './components/BottomNav';
import { DetailModal } from './components/DetailModal';

export default function App() {
  const [activeTab, setActiveTab] = useState<NavTab>('home');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedGenre, setSelectedGenre] = useState('All');
  const [selectedItem, setSelectedItem] = useState<CatalogItem | null>(null);

  const handleResetFilters = () => {
    setActiveTab('home');
    setSearchQuery('');
    setSelectedGenre('All');
  };

  const filteredItems = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return CATALOG_ITEMS.filter((item) => {
      if (activeTab === 'movies' && item.type !== 'movie') return false;
      if (activeTab === 'series' && item.type !== 'series') return false;
      if (selectedGenre !== 'All' && item.genre !== selectedGenre) return false;
      if (query) {
        const matchesTitle = item.title.toLowerCase().includes(query);
        const matchesGenre = item.genre.toLowerCase().includes(query);
        const matchesCast = item.cast.some((member) => member.toLowerCase().includes(query));
        if (!matchesTitle && !matchesGenre && !matchesCast) return false;
      }
      return true;
    });
  }, [activeTab, searchQuery, selectedGenre]);

  const activeLabel = useMemo(() => {
    const parts: string[] = [];
    if (activeTab === 'movies') parts.push('Movies');
    if (activeTab === 'series') parts.push('Series');
    if (selectedGenre !== 'All') parts.push(selectedGenre);
    if (searchQuery.trim()) parts.push(`"${searchQuery.trim()}"`);
    return parts.length ? `${parts.join(' · ')} (${filteredItems.length})` : undefined;
  }, [activeTab, selectedGenre, searchQuery, filteredItems.length]);

  return (
    <div className="min-h-dvh w-full bg-[#101721] text-white flex flex-col">
      <Header
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        onLogoClick={handleResetFilters}
      />

      <PosterGrid
        items={filteredItems}
        onSelectItem={setSelectedItem}
        onResetFilters={handleResetFilters}
        activeLabel={activeLabel}
      />

      <BottomNav activeTab={activeTab} onSelectTab={setActiveTab} />

      <DetailModal item={selectedItem} onClose={() => setSelectedItem(null)} />
    </div>
  );
}
