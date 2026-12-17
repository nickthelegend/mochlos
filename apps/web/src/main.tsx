import "./polyfill";
import "@fontsource/titillium-web/400.css";
import "@fontsource/titillium-web/600.css";
import "@fontsource/titillium-web/700.css";
import "@fontsource/0xproto/400.css";
import "@fontsource/michroma/400.css";
import "./styles/tokens.css";
import "./styles/app.css";
import { StrictMode, Suspense, lazy } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Outlet, Route, Routes, useLocation } from "react-router-dom";
import { WalletProvider } from "./lib/wallet";
import { BottomTabs, Footer, TopBar, WalletPanel, useRouteFocus } from "./ui/Shell";
import { Landing } from "./pages/Landing";

const Funds = lazy(() => import("./pages/Funds"));
const FundDetail = lazy(() => import("./pages/FundDetail"));
const NotesPage = lazy(() => import("./pages/Notes"));
const NoteMarket = lazy(() => import("./pages/NoteMarket"));
const Vault = lazy(() => import("./pages/Vault"));
const Keeper = lazy(() => import("./pages/Keeper"));
const Docs = lazy(() => import("./pages/Docs"));
const NotFound = lazy(() => import("./pages/NotFound"));

function Layout() {
  useRouteFocus();
  const loc = useLocation();
  const landing = loc.pathname === "/";
  return (
    <div className={`app ${landing ? "is-landing" : "is-app"}`}>
      <a className="skip" href="#main">
        Skip to content
      </a>
      <TopBar />
      <main id="main">
        <Suspense fallback={<div className="page-wait" aria-busy="true" />}>
          <Outlet />
        </Suspense>
      </main>
      <Footer />
      {!landing && <BottomTabs />}
      <WalletPanel />
    </div>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <WalletProvider>
      <BrowserRouter>
        <Routes>
          <Route element={<Layout />}>
            <Route index element={<Landing />} />
            <Route path="funds" element={<Funds />} />
            <Route path="funds/:key" element={<FundDetail />} />
            <Route path="notes" element={<NotesPage />} />
            <Route path="notes/:market" element={<NoteMarket />} />
            <Route path="vault" element={<Vault />} />
            <Route path="keeper" element={<Keeper />} />
            <Route path="docs" element={<Docs />} />
            <Route path="*" element={<NotFound />} />
          </Route>
        </Routes>
      </BrowserRouter>
    </WalletProvider>
  </StrictMode>,
);
