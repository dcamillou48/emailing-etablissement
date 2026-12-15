import { Alert, Button, Card, Group, NumberInput, Stack, Switch, Text, Title } from '@mantine/core'
import { useEffect, useState } from 'react'
import type { OutlookStatus, Settings as S } from '@shared/types'
import { api } from '../api'
import { attempt, notifyOk } from '../util'

export function Settings({ outlook, onCheckOutlook }: { outlook: OutlookStatus | null; onCheckOutlook: () => void }) {
  const [s, setS] = useState<S | null>(null)
  useEffect(() => void api['settings:get']().then(setS), [])
  if (!s) return null

  const save = async () => {
    const r = await attempt(() => api['settings:save'](s))
    if (r) {
      setS(r)
      notifyOk('Réglages enregistrés.')
    }
  }

  return (
    <Stack maw={720}>
      <Title order={2}>Réglages</Title>

      <Card withBorder>
        <Title order={4} mb="xs">
          Envoi par Outlook
        </Title>
        <Text size="sm" c="dimmed" mb="md">
          Le logiciel confie chaque e-mail à Outlook classique, installé sur cet ordinateur, qui l'envoie avec votre
          compte de l'établissement. Aucun identifiant ni mot de passe n'est enregistré par le logiciel.
        </Text>
        {outlook?.available ? (
          <Alert color="green" variant="light" mb="md">
            Outlook répond : compte {outlook.account?.name} ({outlook.account?.username}).
            {outlook.accounts.length > 1 && ` Autres adresses disponibles : ${outlook.accounts.filter((a) => a !== outlook.account?.username.toLowerCase()).join(', ')}.`}
          </Alert>
        ) : (
          <Alert color="orange" variant="light" mb="md">
            {outlook?.problem ?? 'Outlook n’a pas encore été vérifié.'} Le « nouvel Outlook » ne convient pas : utilisez
            Outlook classique (voir le guide d'installation).
          </Alert>
        )}
        <Button variant="light" onClick={onCheckOutlook}>
          Vérifier Outlook maintenant
        </Button>
      </Card>

      <Card withBorder>
        <Title order={4} mb="xs">
          Rythme d'envoi
        </Title>
        <Text size="sm" c="dimmed" mb="md">
          Microsoft 365 accepte 30 e-mails par minute et 10 000 destinataires par jour pour chaque adresse. Le logiciel
          garde une marge : à 25 par minute, 1 000 e-mails partent en 40 minutes environ.
        </Text>
        <Group grow>
          <NumberInput
            label="E-mails par minute"
            min={1}
            max={30}
            value={s.ratePerMinute}
            onChange={(v) => setS({ ...s, ratePerMinute: Number(v) || 25 })}
          />
          <NumberInput
            label="Plafond sur 24 heures (par boîte)"
            min={1}
            max={10000}
            step={500}
            value={s.dailyCap}
            onChange={(v) => setS({ ...s, dailyCap: Number(v) || 9000 })}
          />
        </Group>
        <Switch
          mt="md"
          label="Ajouter l'en-tête de désinscription automatique (bouton « Se désabonner » de Gmail et Outlook)"
          description="Fonction à l'essai : si le bouton n'apparaît pas, le lien « Se désinscrire » du pied de page reste actif."
          checked={s.listUnsubscribeHeader}
          onChange={(e) => setS({ ...s, listUnsubscribeHeader: e.currentTarget.checked })}
        />
      </Card>

      <Alert variant="light" color="gray">
        Les données sont dans un fichier chiffré sur cet ordinateur. Pensez à ranger la clé de secours (affichée au
        premier lancement) hors de l'ordinateur.
      </Alert>

      <Group justify="flex-end">
        <Button onClick={save}>Enregistrer</Button>
      </Group>
    </Stack>
  )
}
