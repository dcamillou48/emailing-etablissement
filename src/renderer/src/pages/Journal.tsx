import { Alert, Button, Group, Stack, Table, Text, Title } from '@mantine/core'
import { IconShieldCheck } from '@tabler/icons-react'
import { useEffect, useState } from 'react'
import type { JournalCheck, JournalEntry } from '@shared/types'
import { api } from '../api'
import { formatDate } from '../util'

export function Journal() {
  const [rows, setRows] = useState<JournalEntry[]>([])
  const [check, setCheck] = useState<JournalCheck | null>(null)
  useEffect(() => void api['journal:list']().then(setRows), [])

  return (
    <Stack>
      <Group justify="space-between">
        <div>
          <Title order={2}>Journal</Title>
          <Text size="sm" c="dimmed">
            Toutes les actions importantes, dans l'ordre. Chaque ligne est scellée avec la précédente : une
            modification après coup se verrait.
          </Text>
        </div>
        <Button variant="light" leftSection={<IconShieldCheck size={16} />} onClick={async () => setCheck(await api['journal:verify']())}>
          Vérifier l'intégrité
        </Button>
      </Group>
      {check && (
        <Alert color={check.ok ? 'green' : 'red'}>
          {check.ok
            ? `Journal intact : ${check.entries} entrée(s) vérifiée(s).`
            : `Le journal a été modifié à partir de l'entrée n°${check.brokenAt}.`}
        </Alert>
      )}
      <Table striped fz="sm">
        <Table.Thead>
          <Table.Tr>
            <Table.Th w={150}>Date</Table.Th>
            <Table.Th w={260}>Action</Table.Th>
            <Table.Th>Détail</Table.Th>
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {rows.map((r) => (
            <Table.Tr key={r.id}>
              <Table.Td>{formatDate(r.at)}</Table.Td>
              <Table.Td>{r.action}</Table.Td>
              <Table.Td c="dimmed">{r.detail}</Table.Td>
            </Table.Tr>
          ))}
        </Table.Tbody>
      </Table>
    </Stack>
  )
}
