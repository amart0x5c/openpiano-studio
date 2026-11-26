import type { Strings } from '../i18n'
import type { Sign } from '../music/signs'

export function SignDetails({ sign, t }: { sign: Sign; t: Strings }) {
  return (
    <>
      <strong>{sign.title}</strong>
      {sign.fingering ? (
        <small className="finger-source">
          {t.bar} {sign.bar} · {t.fingering.source[sign.fingering.source]}
        </small>
      ) : (
        <small>
          {' '}
          · {t.bar} {sign.bar}
        </small>
      )}
      <p>{sign.description}</p>
    </>
  )
}
