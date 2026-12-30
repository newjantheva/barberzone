import "@fontsource-variable/archivo/wdth.css";
import "./styles.css";
import { StrictMode, useEffect } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Link, MemoryRouter, Outlet, Route, Routes, useLocation } from "react-router";
import { isDemo } from "./api";
import { LogIn, NewPassword, ResetPassword, SignUp } from "./barber/Account";
import { BarberLayout } from "./barber/BarberLayout";
import { Calendar } from "./barber/Calendar";
import { Chairs } from "./barber/Chairs";
import { Channels, GoogleReturn } from "./barber/Channels";
import { Customers } from "./barber/Customers";
import { Overview } from "./barber/Overview";
import { Services } from "./barber/Services";
import { Settings } from "./barber/Settings";
import { Stats } from "./barber/Stats";
import { BookingPage } from "./pages/BookingPage";
import { Home } from "./pages/Home";
import { ShopPage } from "./pages/ShopPage";
import { useTitle } from "./ui";

function Layout() {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);
  return (
    <>
      {isDemo && <p className="demo">Demo med opdigtede shops og anmeldelser. Intet bliver gemt eller sendt.</p>}
      <header className="top">
        <Link to="/" className="brand">BarberZone</Link>
        <nav>
          {pathname.startsWith("/barber") ? <Link to="/">Find en barber</Link> : <Link to="/barber">For barbere</Link>}
        </nav>
      </header>
      <main>
        <Outlet />
      </main>
    </>
  );
}

function NotFound() {
  useTitle("Siden findes ikke");
  return (
    <div className="narrow">
      <h1>Siden findes ikke</h1>
      <p>Linket er måske skrevet forkert. <Link to="/">Find en barber</Link></p>
    </div>
  );
}

// The demo lives inside another page, which owns the address bar.
const Router = isDemo ? MemoryRouter : BrowserRouter;

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Router>
      <Routes>
        <Route element={<Layout />}>
          <Route index element={<Home />} />
          <Route path="tid/:token" element={<BookingPage />} />
          <Route path="barber/log-ind" element={<LogIn />} />
          <Route path="barber/opret" element={<SignUp />} />
          <Route path="barber/glemt" element={<ResetPassword />} />
          <Route path="barber/ny-adgangskode/:token" element={<NewPassword />} />
          <Route path="barber" element={<BarberLayout />}>
            <Route index element={<Overview />} />
            <Route path="kalender" element={<Calendar />} />
            <Route path="kunder" element={<Customers />} />
            <Route path="tal" element={<Stats />} />
            <Route path="klipninger" element={<Services />} />
            <Route path="stole" element={<Chairs />} />
            <Route path="kanaler" element={<Channels />} />
            <Route path="google" element={<GoogleReturn />} />
            <Route path="shop" element={<Settings />} />
          </Route>
          <Route path=":slug" element={<ShopPage />} />
          <Route path="*" element={<NotFound />} />
        </Route>
      </Routes>
    </Router>
  </StrictMode>,
);
