import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api } from '../api';
import { Button, Card, money, shortId, useSubmit } from '../ui';

/**
 * Stand-in for the PayU hosted checkout, used when PAYU_KEY/PAYU_SALT aren't configured.
 * The backend settles the payment exactly like a real PayU callback would.
 */
export default function PayuSimulator() {
  const { txnid } = useParams();
  const [params] = useSearchParams();
  const nav = useNavigate();
  const { busy, run } = useSubmit();

  const finish = async (success: boolean) => {
    await run(() => api('/payments/simulate', { method: 'POST', body: { txnid, success } }), success ? 'Payment captured' : 'Payment declined');
    nav(`/orders?payment=${success ? 'success' : 'failed'}`);
  };

  return (
    <div className="mx-auto max-w-md">
      <Card>
        <div className="mb-4 flex items-center justify-between">
          <span className="text-xl font-bold text-emerald-600">PayU</span>
          <span className="rounded bg-amber-100 px-2 py-0.5 text-xs text-amber-700">Test simulator</span>
        </div>
        <p className="text-sm text-gray-500">Order {shortId(params.get('order') ?? '')}</p>
        <p className="text-sm text-gray-500">Transaction {txnid}</p>
        <p className="my-4 text-3xl font-semibold">{money(params.get('amount'))}</p>
        <div className="flex gap-2">
          <Button className="flex-1" disabled={busy} onClick={() => finish(true)}>Pay successfully</Button>
          <Button variant="secondary" className="flex-1" disabled={busy} onClick={() => finish(false)}>Simulate failure</Button>
        </div>
        <p className="mt-4 text-xs text-gray-400">Set PAYU_KEY and PAYU_SALT in backend/.env to use the real PayU test checkout instead.</p>
      </Card>
    </div>
  );
}
