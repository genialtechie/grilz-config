import { Link } from 'react-router-dom';
import { STATUS_LABEL } from '../../admin/leadsCsv';
import { ago, usd } from '../ui';
import { designOf, type Request } from './requests';

export function Status({ status }: { status: string }) {
  return <span className="vd-status" data-status={status}>{STATUS_LABEL[status] ?? status}</span>;
}

export function RequestRow({ request, to, showStatus = true }: { request: Request; to: string; showStatus?: boolean }) {
  return (
    <li>
      <Link className="vd-request" to={to}>
        {request.image ? <img src={request.image} alt="" loading="lazy" /> : <i aria-hidden="true" />}
        <span className="vd-request__who"><strong>{request.name}</strong><small>{designOf(request).join(' · ') || 'Design'}</small></span>
        {showStatus && <Status status={request.status} />}
        <b>{usd(request.total)}</b>
        <time dateTime={request.created_at}>{ago(request.created_at)}</time>
      </Link>
    </li>
  );
}
