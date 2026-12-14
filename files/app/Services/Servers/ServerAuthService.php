<?php

namespace Convoy\Services\Servers;

use Convoy\Models\Server;
use Convoy\Repositories\Proxmox\Server\ProxmoxConfigRepository;
use Convoy\Repositories\Proxmox\Server\ProxmoxGuestAgentRepository;
use Illuminate\Support\Str;

class ServerAuthService
{
    public function __construct(
        private ProxmoxConfigRepository $configRepository,
        private ProxmoxGuestAgentRepository $guestAgentRepository,
    ) {
    }

    public function updatePassword(Server $server, string $password, ?string $username = null): void
    {
        $configUpdate = ['cipassword' => $password];
        $cleanUser = trim((string) $username);
        if ($cleanUser !== '') {
            $configUpdate['ciuser'] = $cleanUser;
        }

        $this->configRepository->setServer($server)->update($configUpdate);

        try {
            $targetUser = $cleanUser;
            if ($targetUser === '') {
                $osInfo = $this->guestAgentRepository->setServer($server)->guestAgentOs();
                if (is_array($osInfo) && isset($osInfo['result']['name'])) {
                    $osName = $osInfo['result']['name'];
                    $targetUser = Str::contains(Str::lower($osName), 'windows') ? 'Administrator' : 'root';
                }
            }

            if ($targetUser !== '') {
                $this->guestAgentRepository
                    ->setServer($server)
                    ->updateGuestAgentPassword($targetUser, $password);
            }
        } catch (\Exception $e) {
            // Guest agent may be offline; cloud-init password is still saved for next boot
        }
    }

    public function getSSHKeys(Server $server): string
    {
        $raw = collect($this->configRepository->setServer($server)->getConfig())->where('key', '=', 'sshkeys')->first()['value'] ?? '';

        return rawurldecode($raw);
    }

    public function updateSSHKeys(Server $server, ?string $keys): void
    {
        if (! empty($keys)) {
            $this->configRepository->setServer($server)->update(['sshkeys' => rawurlencode($keys)]);
        } else {
            $this->configRepository->setServer($server)->update(['delete' => 'sshkeys']);
        }
    }
}
