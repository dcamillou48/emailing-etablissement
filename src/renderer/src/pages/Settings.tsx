import { Alert, Button, Card, Group, NumberInput, Stack, Switch, Text, TextInput, Title } from '@mantine/core'
import { useEffect, useState } from 'react'
import type { Settings as S } from '@shared/types'
import { api } from '../api'
import { attempt, notifyOk } from '../util'

export function Settings({ onSaved }: { onSaved: () => void }) {
  const [s, setS] = useState<S | null>(null)
  useEffect(() => void api['settings:get']().then(setS), [])
  if (!s) return null

  const save = async () => {
    const r = await attempt(() => api['settings:save'](s))
    if (r) {
      setS(r)
      notifyOk('Réglages enregistrés.')
      onSaved()
    }
  }

  return (
    <Stack maw={720}>
      <Title order={2}>Réglages</Title>

      <Card withBorder>
        <Title order={4} mb="xs">
          Connexion Microsoft 365
        </Title>
        <Text size="sm" c="dimmed" mb="md">
          Identifiants fournis par le service informatique après l'inscription du logiciel dans Microsoft Entra ID.
          Aucun mot de passe n'est enregistré : vous vous connectez avec votre compte de l'établissement.
        </Text>
        <Stack>
          <TextInput
            label="Identifiant du locataire (Tenant ID)"
            value={s.tenantId}
            onChange={(e) => setS({ ...s, tenantId: e.currentTarget.value })}
          />
          <TextInput
            label="Identifiant de l'application (Client ID)"
            value={s.clientId}
            onChange={(e) => setS({ ...s, clientId: e.currentTarget.value })}
          />
        </Stack>
      </Card>

      <Card withBorder>
        <Title order={4} mb="xs">
          Rythme d'envoi
        </Title>
        <Text size="sm" c="dimmed" mb="md">
          Microsoft 365 autorise 30 e-mails par minute et 10 000 destinataires par jour pour chaque boîte. Le logiciel
          garde une marge.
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
          description="Fonction à l'essai : si Microsoft 365 la refuse, elle se désactive seule et le lien du pied de page reste actif."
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
