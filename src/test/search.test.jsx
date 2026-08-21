import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { AppProvider } from '../context/AppContext';
import SearchPage from '../pages/Search';

const LS_KEY = 'freakymustard:v2:recentSearches';

// Mock API modules to avoid real network calls
vi.mock('../api/englishApi', () => ({
  searchContent: vi.fn().mockResolvedValue({ results: [] }),
}));

vi.mock('../api/tamilApi', () => ({
  searchMovies: vi.fn().mockResolvedValue([]),
}));

beforeEach(() => {
  localStorage.clear();
});

function renderSearch() {
  return render(
    <AppProvider>
      <MemoryRouter initialEntries={['/search']}>
        <SearchPage />
      </MemoryRouter>
    </AppProvider>
  );
}

describe('Search page — recent searches on intent', () => {
  it('typing does not add a recent search immediately', async () => {
    const user = userEvent.setup();
    renderSearch();
    const input = screen.getByRole('searchbox');

    await user.type(input, 'interstellar');

    // Right after typing — before debounce fires — recents must be empty
    const stored = JSON.parse(localStorage.getItem(LS_KEY) || '[]');
    expect(stored).toEqual([]);
  });

  it('pressing Enter records exactly one recent search', async () => {
    const user = userEvent.setup();
    renderSearch();
    const input = screen.getByRole('searchbox');

    await user.type(input, 'interstellar');
    await user.keyboard('{Enter}');

    const stored = JSON.parse(localStorage.getItem(LS_KEY) || '[]');
    expect(stored).toEqual(['interstellar']);
  });

  it('does not duplicate on rapid Enter presses', async () => {
    const user = userEvent.setup();
    renderSearch();
    const input = screen.getByRole('searchbox');

    await user.type(input, 'interstellar');
    await user.keyboard('{Enter}');
    await user.keyboard('{Enter}');
    await user.keyboard('{Enter}');

    const stored = JSON.parse(localStorage.getItem(LS_KEY) || '[]');
    expect(stored).toEqual(['interstellar']);
  });

  it('clicking a result card records the query via onClickCapture', async () => {
    const { searchContent } = await import('../api/englishApi');
    searchContent.mockImplementation((type) => {
      if (type === 'movies') {
        return Promise.resolve({
          results: [{ id: 'tt1', title: 'Interstellar', poster: '/poster.jpg' }],
        });
      }
      return Promise.resolve({ results: [] });
    });

    const user = userEvent.setup();
    renderSearch();
    const input = screen.getByRole('searchbox');

    await user.type(input, 'interstellar');

    // Wait for debounce + search to complete so results render
    await waitFor(() => {
      expect(screen.getByText('English Movies')).toBeTruthy();
    });

    // Click the result card (PosterCard renders a Link with aria-label "Watch ...")
    const card = screen.getByRole('link', { name: /watch interstellar/i });
    await user.click(card);

    const stored = JSON.parse(localStorage.getItem(LS_KEY) || '[]');
    expect(stored).toEqual(['interstellar']);
  });
});
