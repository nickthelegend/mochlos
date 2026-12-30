import "./polyfill";
import "@fontsource/mozilla-text/400.css";
import "@fontsource/mozilla-text/500.css";
import "@fontsource/mozilla-text/600.css";
import "./styles/tokens.css";
import "./styles/app.css";
import "./styles/rig.css";
import "./styles/bench.css";
import "./styles/home.css";
import "./styles/fund.css";
import "./styles/board.css";
import "./styles/ticket.css";
import "./styles/pages.css";
import "./styles/trade.css";
import "./styles/cheat.css";
import "./styles/play.css";
import { StrictMode, Suspense, lazy } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Navigate, Route, Routes, useLocation, useOutlet, useParams } from "react-router-dom";
import { KeeperProvider } from "./lib/keeper";
import { WalletProvider } from "./lib/wallet";
import { BottomTabs, Footer, SignAgain, TopBar, WalletPanel, useRouteFocus } from "./ui/Shell";
import { Landing } from "./pages/Landing";
import { MotionRoot, RouteFade } from "./motion/kit";

const Trade = lazy(() => import("./pages/Trade"));
const Funds = lazy(() => import("./pages/Funds"));
const FundDetail = lazy(() => import("./pages/FundDetail"));
const NotesPage = lazy(() => import("./pages/Notes"));
const NoteMarket = lazy(() => import("./pages/NoteMarket"));
const Vault = lazy(() => import("./pages/Vault"));
const Keeper = lazy(() => import("./pages/Keeper"));
const Try = lazy(() => import("./pages/Try"));
const Play = lazy(() => import("./pages/Play"));
const Cheat = lazy(() => import("./pages/Cheat"));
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
  const landing = loc.pathname === "/";
  return (
    <div className={`app ${landing ? "is-landing" : "is-app"}`}>
      <a className="skip" href="#main">
        Skip to content
      </a>
      <TopBar />
      <main id="main">
        <RouteFade id={loc.pathname.replace(/^\/funds\/.+/, "/funds/:key").replace(/^\/(trade|cover).*/, "/trade")} onSwap={settleRoute}>
          <Suspense fallback={<div className="page-wait" aria-busy="true" />}>
            {page}
          </Suspense>
        </RouteFade>
      </main>
      <Footer big={landing} />
      {!landing && <BottomTabs />}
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
              <Route path="cheat" element={<Cheat />} />
              <Route path="*" element={<NotFound />} />
            </Route>
          </Routes>
        </BrowserRouter>
        </KeeperProvider>
      </WalletProvider>
    </MotionRoot>
  </StrictMode>,
);
