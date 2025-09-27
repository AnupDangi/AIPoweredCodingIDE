import sys
import heapq

def dijkstra(matrix, start_node):
    """
    Dijkstra's algorithm to find the shortest path from the start node to all other nodes in the graph.

    Parameters:
    matrix (list of lists): The adjacency matrix representing the graph.
    start_node (int): The node to start the search from.

    Returns:
    distances (list): A list of the shortest distances from the start node to all other nodes.
    """
    # Get the number of nodes in the graph
    num_nodes = len(matrix)

    # Initialize the distances list with infinity for all nodes except the start node
    distances = [sys.maxsize] * num_nodes
    distances[start_node] = 0

    # Create a priority queue to store nodes to be visited
    priority_queue = [(0, start_node)]

    while priority_queue:
        # Extract the node with the minimum distance from the priority queue
        current_distance, current_node = heapq.heappop(priority_queue)

        # If the current distance is greater than the already known distance, skip this node
        if current_distance > distances[current_node]:
            continue

        # Iterate over all neighbors of the current node
        for neighbor, weight in enumerate(matrix[current_node]):
            # If there is no edge between the current node and the neighbor, skip this neighbor
            if weight == 0:
                continue

            # Calculate the distance to the neighbor through the current node
            distance = current_distance + weight

            # If this distance is less than the already known distance, update the distance and push the neighbor to the priority queue
            if distance < distances[neighbor]:
                distances[neighbor] = distance
                heapq.heappush(priority_queue, (distance, neighbor))

    return distances

# Example usage:
matrix = [
    [0, 4, 0, 0, 0, 0, 0, 8, 0],
    [4, 0, 8, 0, 0, 0, 0, 11, 0],
    [0, 8, 0, 7, 0, 4, 0, 0, 2],
    [0, 0, 7, 0, 9, 14, 0, 0, 0],
    [0, 0, 0, 9, 0, 10, 0, 0, 0],
    [0, 0, 4, 14, 10, 0, 2, 0, 0],
    [0, 0, 0, 0, 0, 2, 0, 1, 6],
    [8, 11, 0, 0, 0, 0, 1, 0, 7],
    [0, 0, 2, 0, 0, 0, 6, 7, 0]
]

start_node = 0
distances = dijkstra(matrix, start_node)

print("Shortest distances from node", start_node, ":")
for node, distance in enumerate(distances):
    print("Node", node, ":", distance)