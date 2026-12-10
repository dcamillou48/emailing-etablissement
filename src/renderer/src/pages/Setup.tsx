import { Alert, Button, Center, Checkbox, Code, Paper, Stack, Stepper, Text, TextInput, Title } from '@mantine/core'
import { IconKey, IconShieldLock } from '@tabler/icons-react'
import { useEffect, useState } from 'react'
import { api } from '../api'
import { attempt } from '../util'

const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** Premier lancement : clé de secours, puis identifiants Microsoft 365 (facultatifs à ce stade). */
export function Setup({ onDone }: { onDone: () => void }) {
  const [step, setStep] = useState(0)
  const [key, setKey] = useState<string | null>(null)
  const [noted, setNoted] = useState(false)
  const [tenantId, setTenantId] = useState('')
  const [clientId, setClientId] = useState('')

  useEffect(() => {
    void api['settings:recoveryKey']().then(setKey)
  }, [])

  const finish = async (withIds: boolean) => {
    const r = await attempt(() =>
      api['settings:save']({
        recoveryKeyAcknowledged: true,
        ...(withIds ? { tenantId: tenantId.trim(), clientId: clientId.trim() } : {})
      })
    )
    if (r) onDone()
  }

  return (
    <Center mih="100vh" bg="gray.0" p="lg">
      <Paper withBorder shadow="sm" p="xl" maw={720} w="100%">
        <Title order={2} mb="xs">
          Bienvenue
        </Title>
        <Text c="dimmed" mb="lg">
          Deux étapes avant de commencer. Toutes les données restent sur cet ordinateur, dans un fichier chiffré.
        </Text>
        <Stepper active={step} size="sm" mb="lg">
          <Stepper.Step label="Clé de secours" icon={<IconKey size={16} />} />
          <Stepper.Step label="Microsoft 365" icon={<IconShieldLock size={16} />} />
        </Stepper>

        {step === 0 && (
          <Stack>
            <Text>
              Voici la <b>clé de secours</b> de la base de données. Elle ne sera <b>plus jamais affichée</b>. Elle
              seule permet de récupérer les données sur un autre ordinateur (sauvegarde, panne, vol).
            </Text>
            <Code block fz="lg" ta="center" style={{ letterSpacing: 1 }}>
              {key ?? '…'}
            </Code>
            <Alert color="orange" variant="light">
              Recopiez-la sur papier ou imprimez cette page (Ctrl + P), et rangez-la en lieu sûr, hors de cet
              ordinateur. Ne l'envoyez pas par e-mail.
            </Alert>
            <Checkbox
              label="J'ai recopié la clé de secours et je l'ai rangée en lieu sûr"
              checked={noted}
              onChange={(e) => setNoted(e.currentTarget.checked)}
            />
            <Button disabled={!noted} onClick={() => setStep(1)} style={{ alignSelf: 'flex-end' }}>
              Continuer
            </Button>
          </Stack>
        )}

        {step === 1 && (
          <Stack>
            <Text>
              Ces deux identifiants sont fournis par le service informatique après l'inscription du logiciel dans
              Microsoft Entra ID (voir le guide d'installation). Si vous ne les avez pas encore, vous pouvez les saisir
              plus tard dans Réglages : en attendant, vous pouvez déjà importer des contacts et préparer des
              campagnes.
            </Text>
            <TextInput
              label="Identifiant du locataire (Tenant ID)"
              placeholder="00000000-0000-0000-0000-000000000000"
              value={tenantId}
              onChange={(e) => setTenantId(e.currentTarget.value)}
              error={tenantId && !GUID.test(tenantId.trim()) ? 'Format attendu : 8-4-4-4-12 caractères' : null}
            />
            <TextInput
              label="Identifiant de l'application (Client ID)"
              placeholder="00000000-0000-0000-0000-000000000000"
              value={clientId}
              onChange={(e) => setClientId(e.currentTarget.value)}
              error={clientId && !GUID.test(clientId.trim()) ? 'Format attendu : 8-4-4-4-12 caractères' : null}
            />
            <Stack gap="xs" align="flex-end">
              <Button
                disabled={!GUID.test(tenantId.trim()) || !GUID.test(clientId.trim())}
                onClick={() => finish(true)}
              >
                Enregistrer et commencer
              </Button>
              <Button variant="subtle" onClick={() => finish(false)}>
                Je les saisirai plus tard
              </Button>
            </Stack>
          </Stack>
        )}
      </Paper>
    </Center>
  )
}
