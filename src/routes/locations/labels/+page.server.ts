import { publicBaseUrl } from '$lib/server/config';
import { getDescendantIds, getLocationForPage, getLocations } from '$lib/server/locations';
import { qrSvg } from '$lib/qr';

const LOOPBACK = /^(localhost|127\.\d+\.\d+\.\d+|\[::1\])$|\.localhost$/i;

export function load({ url, request }: { url: URL; request: Request }) {
  const rootId = url.searchParams.get('in');
  const root = rootId ? getLocationForPage(rootId) : null;
  const wanted = root ? new Set([root.id, ...getDescendantIds(root.id)]) : null;

  // A printed label has to keep working for years. Ingress addresses contain a
  // token and need a signed-in Home Assistant session, so never print those.
  // Without a usable address the label carries only the location, which the
  // in-app scanner understands and a phone's camera does not.
  const viaIngress = Boolean(request.headers.get('x-ingress-path'));
  const configured = /^https?:\/\//i.test(publicBaseUrl) ? publicBaseUrl : '';
  const base = configured || (viaIngress ? '' : url.origin);

  const labels = getLocations()
    .filter((location) => !wanted || wanted.has(location.id))
    .map((location) => ({
      id: location.id,
      name: location.name,
      code: location.code,
      parent: location.path.slice(0, -1).join(' / '),
      qr: qrSvg(base ? `${base}/locations/${location.id}#contents` : `inventory:/locations/${location.id}`)
    }));

  return {
    root: root ? { id: root.id, name: root.name } : null,
    labels,
    base,
    loopback: Boolean(base) && LOOPBACK.test(new URL(base).hostname)
  };
}
