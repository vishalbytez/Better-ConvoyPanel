<?php

namespace Convoy\Http\Controllers\Admin\Nodes;

use Convoy\Http\Controllers\ApiController;
use Convoy\Http\Requests\Admin\Nodes\StoreNodeRequest;
use Convoy\Http\Requests\Admin\Nodes\UpdateNodeRequest;
use Convoy\Models\Filters\FiltersNodeWildcard;
use Convoy\Models\Node;
use Convoy\Transformers\Admin\NodeTransformer;
use Illuminate\Http\Request;
use Spatie\QueryBuilder\AllowedFilter;
use Spatie\QueryBuilder\QueryBuilder;
use Symfony\Component\HttpKernel\Exception\AccessDeniedHttpException;

class NodeController extends ApiController
{
    public function index(Request $request)
    {
        $nodes = QueryBuilder::for(Node::query())
                             ->withCount(['servers'])
                             ->allowedFilters(
                                 [AllowedFilter::exact('id'), 'name', 'fqdn', AllowedFilter::exact(
                                     'location_id',
                                 ), AllowedFilter::exact(
                                     'coterm_id',
                                 )->nullable(), AllowedFilter::custom(
                                     '*',
                                     new FiltersNodeWildcard(),
                                 )],
                             )
                             ->paginate(min($request->query('per_page', 50), 100))->appends(
                $request->query(),
            );

        return fractal($nodes, new NodeTransformer())->respond();
    }

    public function show(Node $node)
    {
        $node->append(['memory_allocated', 'disk_allocated']);

        $node->loadCount('servers');

        return fractal($node, new NodeTransformer())->respond();
    }

    public function store(StoreNodeRequest $request)
    {
        $node = Node::create($request->validated());

        return fractal($node, new NodeTransformer())->respond();
    }

    public function update(UpdateNodeRequest $request, Node $node)
    {
        $node->update($request->validated());

        return fractal($node, new NodeTransformer())->respond();
    }

    public function updateDeploymentPause(Request $request, Node $node, \Convoy\Services\Servers\ServerBuildDispatchService $dispatchService)
    {
        $validated = $request->validate(['paused' => ['required', 'boolean']]);
        $paused = (bool) $validated['paused'];

        $node->update(['deployment_paused' => $paused]);

        $released = 0;
        if (! $paused) {
            $released = $dispatchService->releasePending($node);
        }

        \Convoy\Services\Audit\AuditLogger::log(
            $paused ? 'node.deployment_paused' : 'node.deployment_resumed',
            $paused
                ? "Deployments paused on node \"{$node->name}\""
                : "Deployments resumed on node \"{$node->name}\" ({$released} pending deployment(s) started)",
            $request->user(),
            ['subject_type' => 'Node', 'subject_label' => $node->name, 'status_code' => 200],
        );

        $node->loadCount('servers');

        return fractal($node, new NodeTransformer())->addMeta(['released' => $released])->respond();
    }

    public function destroy(Node $node)
    {
        $node->loadCount('servers');

        if ($node->servers_count > 0) {
            throw new AccessDeniedHttpException(
                'This node cannot be deleted with servers still associated.',
            );
        }

        $node->delete();

        return $this->returnNoContent();
    }
}
