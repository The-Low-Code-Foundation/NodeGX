import { useState } from 'react';
import { Link, Route, Routes, useNavigate } from 'react-router-dom';

const box = { fontFamily: 'system-ui, sans-serif', maxWidth: '34rem', margin: '2rem auto', padding: '0 1rem', lineHeight: 1.5 };

function Product() {
  const navigate = useNavigate();
  return (
    <>
      <h1>Shito pepper sauce, 500 g</h1>
      <p>GHS 45</p>
      <button id="add" type="button" onClick={() => navigate('/basket')}>
        Add to basket
      </button>
    </>
  );
}

function Basket() {
  return (
    <>
      <h1>Your basket</h1>
      <p>Shito pepper sauce, 500 g × 1</p>
      <Link to="/delivery" data-step="checkout">
        Go to checkout
      </Link>
    </>
  );
}

function Delivery({ where, cfg }) {
  const navigate = useNavigate();
  const [said, setSaid] = useState({ text: '', done: null });
  async function submit(e) {
    e.preventDefault();
    setSaid({ text: '', done: null });
    const field = (name) => e.currentTarget.elements.namedItem(name).value;
    const order = {
      buyerName: field('buyerName'),
      phone: field('phone'),
      address: field('address'),
      country: cfg.country,
      currency: 'GHS',
      lines: [{ productId: cfg.product, quantity: 1 }],
      pay: { [cfg.country]: cfg.cod }
    };
    try {
      const r = await fetch(`${cfg.backend}/functions/placeOrder`, {
        method: 'POST',
        // The one line that links the backend's refusals to this visit.
        headers: { 'Content-Type': 'application/json', 'X-Parse-Application-Id': cfg.appId, ...where.headers() },
        body: JSON.stringify({ order })
      });
      const j = await r.json();
      if (r.ok) navigate('/thanks');
      else setSaid({ text: j.error || 'That did not work.', done: 'refused' });
    } catch {
      setSaid({ text: 'The shop could not be reached.', done: 'error' });
    }
  }
  return (
    <>
      <h1>Where does it go?</h1>
      <form name="delivery" data-step="delivery" onSubmit={submit}>
        <label style={{ display: 'block' }}>
          Your name <input name="buyerName" required />
        </label>
        <label style={{ display: 'block' }}>
          Phone <input name="phone" type="tel" required />
        </label>
        <label style={{ display: 'block' }}>
          Address <input name="address" />
        </label>
        <button type="submit">Place order</button>
      </form>
      <p id="said" role="status" data-done={said.done || undefined}>
        {said.text}
      </p>
    </>
  );
}

function Thanks() {
  return (
    <>
      <h1>Thank you</h1>
      <div className="track" style={{ margin: '1rem 0', padding: '.6rem', border: '1px dashed #999' }}>
        Track my order
      </div>
      <button
        id="print"
        type="button"
        onClick={() => {
          throw new Error('No receipt printer');
        }}
      >
        Print receipt
      </button>
    </>
  );
}

function Home({ cfg }) {
  return (
    <>
      <h1>Market Square</h1>
      <Link to={`/product/${cfg.product}`}>Shito pepper sauce</Link>
    </>
  );
}

export function App({ where, cfg }) {
  return (
    <main id="app" style={box}>
      <Routes>
        <Route path="/product/:id" element={<Product />} />
        <Route path="/basket" element={<Basket />} />
        <Route path="/delivery" element={<Delivery where={where} cfg={cfg} />} />
        <Route path="/thanks" element={<Thanks />} />
        <Route path="*" element={<Home cfg={cfg} />} />
      </Routes>
    </main>
  );
}
