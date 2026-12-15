import { Alert, Button, Center, Checkbox, Code, List, Paper, Stack, Stepper, Text, Title } from '@mantine/core'
import { IconKey, IconMail } from '@tabler/icons-react'
import { useEffect, useState } from 'react'
import { api } from '../api'
import { attempt } from '../util'

/** Premier lancement : clé de secours, puis explication de l'envoi par Outlook. */
export function Setup({ onDone }: { onDone: () => void }) {
  const [step, setStep] = useState(0)
  const [key, setKey] = useState<string | null>(null)
  const [noted, setNoted] = useState(false)

  useEffect(() => {
    void api['settings:recoveryKey']().then(setKey)
  }, [])

  const finish = async () => {
    const r = await attempt(() => api['settings:save']({ recoveryKeyAcknowledged: true }))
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
          <Stepper.Step label="Envoi par Outlook" icon={<IconMail size={16} />} />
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
              Le logiciel envoie les e-mails <b>par Outlook</b>, avec votre compte de l'établissement. Il n'y a rien à
              configurer chez Microsoft. Il suffit que :
            </Text>
            <List size="sm" spacing={4}>
              <List.Item>
                <b>Outlook classique</b> soit installé et que vous y soyez connecté (le « nouvel Outlook » ne convient
                pas : voir le guide d'installation) ;
              </List.Item>
              <List.Item>Outlook reste ouvert pendant les envois ;</List.Item>
              <List.Item>
                pour envoyer depuis une boîte partagée (vie scolaire, CDI…), vous sachiez déjà le faire à la main dans
                Outlook. Sinon, utilisez votre propre adresse.
              </List.Item>
            </List>
            <Alert color="blue" variant="light">
              La première fois, Outlook peut afficher « Un programme tente d'envoyer un e-mail ». Cliquez sur
              « Autoriser ».
            </Alert>
            <Button onClick={finish} style={{ alignSelf: 'flex-end' }}>
              Commencer
            </Button>
          </Stack>
        )}
      </Paper>
    </Center>
  )
}
