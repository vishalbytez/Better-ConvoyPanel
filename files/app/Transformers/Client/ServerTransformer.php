<?php

namespace Convoy\Transformers\Client;

use Convoy\Models\Server;
use Illuminate\Support\Facades\App;
use League\Fractal\TransformerAbstract;
use Convoy\Transformers\Admin\NodeTransformer;
use Convoy\Transformers\Admin\UserTransformer;
use Convoy\Services\Servers\ServerDetailService;

class ServerTransformer extends TransformerAbstract
{
    protected array $availableIncludes = [
        'user',
        'node',
    ];

    public function transform(Server $server)
    {
        $serverEloquentData = App::make(ServerDetailService::class)->getByEloquent($server);

        $data = $serverEloquentData->toArray();

        $data['internal_id'] = $data['id'];
        $data['vmid'] = $server->vmid;
        $data['id'] = $data['uuid_short'];
        unset($data['uuid_short']);

        $user = request()?->user();
        $data['permissions'] = \Convoy\Services\Subusers\Permissions::of($user, $server) ?? [];
        $data['is_owner'] = $user && $user->id === $server->user_id;

        return $data;
    }

    public function includeUser(Server $server)
    {
        return $this->item($server->user, new UserTransformer);
    }

    public function includeNode(Server $server)
    {
        return $this->item($server->node, new NodeTransformer);
    }
}
