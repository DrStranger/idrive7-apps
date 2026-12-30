import { Component, StrictMode, Suspense, lazy, useEffect, useState, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Route, Routes, useLocation } from 'react-router';
import './index.css';
import { getJson } from '@/lib/api';
import { setZone } from '@/lib/format';
import type { AppInfo } from '@/lib/types';
import { AppCtx, AppShell } from '@/components/app-shell';
import { Empty, Loading } from '@/components/common';
import { Button } from '@/components/ui/button';
import { reloadIfStale } from '@/lib/fresh';
import { TooltipProvider } from '@/components/ui/tooltip';
import TripsPage from '@/pages/trips';
import CarHealthPage from '@/pages/car-health';
import CarsPage from '@/pages/cars';
import PapersPage from '@/pages/papers';
import RecordsPage from '@/pages/records';
import TelegramPage from '@/pages/telegram';
import DataPage from '@/pages/data';
import CamsPage from '@/pages/cams';
import RaceboxPage from '@/pages/racebox';
import NotFound from '@/pages/not-found';

// the charts are the heavy part: loaded with the pages that draw them only
const TripPage = lazy(() => import('@/pages/trip'));
const CarPage = lazy(() => import('@/pages/car'));
const RaceboxFilePage = lazy(() => import('@/pages/racebox-file'));
// the car's own renderer and the editor
const DashPage = lazy(() => import('@/pages/dash'));
const DashEditPage = lazy(() => import('@/pages/dash-edit'));

/**
 * A page that could not be loaded or drawn: without this the whole window goes black, menu and all. The commonest cause is a new version of
 * the site under an open window (lib/fresh.ts): then it reloads by itself, once. Another page is another try.
 */
class Boundary extends Component<{ at: string; children: ReactNode }, { broken: '' | 'look' | 'say' }> {
  state = { broken: '' as '' | 'look' | 'say' };
  static getDerivedStateFromError() { return { broken: 'look' as const }; }
  componentDidCatch() { void reloadIfStale().then((r) => { if (!r) this.setState((s) => (s.broken ? { broken: 'say' } : s)); }); }
  componentDidUpdate(was: { at: string }) { if (was.at !== this.props.at && this.state.broken) this.setState({ broken: '' }); }
  render() {
    if (!this.state.broken) return this.props.children;
    if (this.state.broken === 'look') return <Loading />;
    return <Empty title="Страница не загрузилась">Возможно, пропала связь или сайт обновился.<div className="mt-5"><Button variant="outline" size="sm" onClick={() => window.location.reload()}>Обновить страницу</Button></div></Empty>;
  }
}
const Pages = ({ children }: { children: ReactNode }) => <Boundary at={useLocation().pathname}><Suspense fallback={<Loading />}>{children}</Suspense></Boundary>;

function App() {
  const [app, setApp] = useState<AppInfo | null>(null);
  const refreshApp = () =>
    getJson<AppInfo>('/ui/api/app').then(
      (a) => {
        setZone(a.tz);
        setApp(a);
      },
      () => {},
    );
  useEffect(() => {
    refreshApp();
    const t = setInterval(() => document.visibilityState === 'visible' && refreshApp(), 30000);
    return () => clearInterval(t);
  }, []);
  return (
    <AppCtx.Provider value={{ app, refreshApp }}>
      <TooltipProvider delayDuration={200}>
        <BrowserRouter>
          <AppShell>
            {!app ? (
              <Loading />
            ) : (
              <Pages>
                <Routes>
                  <Route path="/" element={<TripsPage />} />
                  <Route path="/t/:car/:trip" element={<TripPage />} />
                  <Route path="/car" element={<CarPage />} />
                  <Route path="/car/health" element={<CarHealthPage />} />
                  <Route path="/papers" element={<PapersPage />} />
                  <Route path="/cars" element={<CarsPage />} />
                  <Route path="/data" element={<DataPage />} />
                  <Route path="/records" element={<RecordsPage />} />
                  <Route path="/tg" element={<TelegramPage />} />
                  <Route path="/cams" element={<CamsPage />} />
                  <Route path="/dash" element={<DashPage />} />
                  <Route path="/dash/:id" element={<DashEditPage />} />
                  <Route path="/racebox" element={<RaceboxPage />} />
                  <Route path="/racebox/:car/:id" element={<RaceboxFilePage />} />
                  <Route path="*" element={<NotFound />} />
                </Routes>
              </Pages>
            )}
          </AppShell>
        </BrowserRouter>
      </TooltipProvider>
    </AppCtx.Provider>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
