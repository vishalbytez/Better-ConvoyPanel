<?php

namespace Convoy\Http\Controllers\Client;

use Convoy\Http\Controllers\ApiController;
use Convoy\Models\Server;
use Convoy\Services\Servers\ServerDetailService;
use Convoy\Transformers\Client\ServerTransformer;
use Illuminate\Http\Request;
use Spatie\QueryBuilder\QueryBuilder;

class IndexController extends ApiController
{
    public function __construct(private ServerDetailService $service)
    {
    }

    public function index(Request $request)
    {
        $user = $request->user();

        $builder = QueryBuilder::for(Server::query())
                               ->with(['addresses'])
                               ->allowedFilters(['name']);

        $type = $request->input('type');

        if ($type === 'all') {
            if (!$user->root_admin) {
                $builder = $builder->whereRaw('1 = 2');
            }
        } else {
            $sharedIds = \Convoy\Models\ServerSubuser::where('user_id', $user->id)->pluck('server_id');
            $builder = $builder->where(function ($q) use ($user, $sharedIds) {
                $q->where('servers.user_id', $user->id)->orWhereIn('servers.id', $sharedIds);
            });
        }

        $servers = $builder->paginate(min($request->query('per_page', 50), 100))->appends(
            $request->query(),
        );

        return fractal($servers, new ServerTransformer())->respond();
    }
}
