import "./polyfill";
import "./styles/ui.css";
import { StrictMode, Suspense, lazy } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Navigate, Route, Routes, useLocation, useOutlet, useParams } from "react-router-dom";
import { KeeperProvider } from "./lib/keeper";
import { WalletProvider } from "./lib/wallet";
import { Header, StatusBar } from "./ui/Header";
import { Footer } from "./ui/Footer";
import { SignAgain, WalletPanel, useRouteFocus } from "./ui/Shell";
import { Landing } from "./pages/Landing";
import { MotionRoot, RouteFade } from "./motion/kit";
import { POOLS } from "./lib/ticks";

const Trade = lazy(() => import("./pages/Trade"));
// one pool for all markets, or a pool for each: which contract this page was built for
const Earn = lazy(() => (POOLS ? import("./pages/Pools") : import("./pages/Earn")));
const Pool = lazy(() => import("./pages/Pool"));
const Portfolio = lazy(() => import("./pages/Portfolio"));
const Funds = lazy(() => import("./pages/Funds"));
const FundDetail = lazy(() => import("./pages/FundDetail"));
const NotesPage = lazy(() => import("./pages/Notes"));
const NoteMarket = lazy(() => import("./pages/NoteMarket"));
const Vault = lazy(() => import("./pages/Vault"));
const Keeper = lazy(() => import("./pages/Keeper"));
const Try = lazy(() => import("./pages/Try"));
const Play = lazy(() => import("./pages/Play"));
const Checks = lazy(() => import("./pages/Cheat"));
const Status = lazy(() => import("./pages/Status"));
const Prices = lazy(() => import("./pages/Prices"));
const Docs = lazy(() => import("./pages/Docs"));
const NotFound = lazy(() => import("./pages/NotFound"));

/** Covering is an order like the others: the trade page, with the short worked out. */
const ToCover = () => <Navigate to={`/trade/${useParams().ticker ?? "SPY"}`} state={{ cover: true }} replace />;

/** After the old page has faded out: scroll to the hash target, or focus the new page's heading. */
function settleRoute() {
  requestAnimationFrame(() => {
    const hash = window.location.hash.slice(1);
    if (hash) document.getElementById(hash)?.scrollIntoView();
    else document.querySelector<HTMLElement>("main h1")?.focus({ preventScroll: true });
  });
}

function Layout() {
  useRouteFocus();
  const loc = useLocation();
  // the element, not <Outlet/>: while the old page fades out it stays the old page. An <Outlet/> would mount the new one in
  // its place and then a second time, and a purchase the first copy had begun would be lost to the second.
  const page = useOutlet();
  const desk = /^\/trade/.test(loc.pathname);
  return (
    <div className="app is-app">
      <a className="skip" href="#main">
        Skip to content
      </a>
      <Header />
      <main id="main">
        <RouteFade id={loc.pathname.replace(/^\/funds\/.+/, "/funds/:key").replace(/^\/(trade|cover).*/, "/trade")} onSwap={settleRoute}>
          <Suspense fallback={<div className="page-wait" aria-busy="true" />}>
            {page}
          </Suspense>
        </RouteFade>
      </main>
      {desk ? <StatusBar /> : <Footer />}
      <WalletPanel />
      <SignAgain />
    </div>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <MotionRoot>
      <WalletProvider>
        <KeeperProvider>
        <BrowserRouter>
          <Routes>
            <Route element={<Layout />}>
              <Route index element={<Landing />} />
              <Route path="trade/:ticker?" element={<Trade />} />
              <Route path="cover/:ticker?" element={<ToCover />} />
              <Route path="earn" element={<Earn />} />
              {POOLS ? <Route path="earn/:ticker" element={<Pool />} /> : null}
              <Route path="portfolio" element={<Portfolio />} />
              <Route path="funds" element={<Funds />} />
              <Route path="funds/:key" element={<FundDetail />} />
              <Route path="notes" element={<NotesPage />} />
              <Route path="notes/:market" element={<NoteMarket />} />
              <Route path="vault/:of?" element={<Vault />} />
              <Route path="keeper" element={<Keeper />} />
              <Route path="prices" element={<Prices />} />
              <Route path="docs" element={<Docs />} />
              <Route path="try" element={<Try />} />
              <Route path="play" element={<Play />} />
              <Route path="checks" element={<Checks />} />
              {/* the address it had before */}
              <Route path="cheat" element={<Navigate to="/checks" replace />} />
              <Route path="status" element={<Status />} />
              <Route path="*" element={<NotFound />} />
            </Route>
          </Routes>
        </BrowserRouter>
        </KeeperProvider>
      </WalletProvider>
    </MotionRoot>
  </StrictMode>,
);
