use std::collections::{BinaryHeap, HashMap};

struct Node {
    id: i32,
    distance: i32,
}

impl PartialEq for Node {
    fn eq(&self, other: &Self) -> bool {
        self.distance == other.distance
    }
}

impl Eq for Node {}

impl PartialOrd for Node {
    fn partial_cmp(&self, other: &Self) -> Option<std::cmp::Ordering> {
        Some(self.cmp(other))
    }
}

impl Ord for Node {
    fn cmp(&self, other: &Self) -> std::cmp::Ordering {
        other.distance.cmp(&self.distance)
    }
}

fn dijkstra(graph: &HashMap<i32, Vec<(i32, i32)>>, start: i32) -> HashMap<i32, i32> {
    let mut distances = HashMap::new();
    let mut priority_queue = BinaryHeap::new();

    distances.insert(start, 0);
    priority_queue.push(Node { id: start, distance: 0 });

    while let Some(Node { id, distance }) = priority_queue.pop() {
        if let Some(&current_distance) = distances.get(&id) {
            if current_distance < distance {
                continue;
            }
        }

        for &(neighbor, edge_weight) in &graph[&id] {
            let new_distance = distance + edge_weight;
            if let Some(&old_distance) = distances.get(&neighbor) {
                if new_distance < old_distance {
                    distances.insert(neighbor, new_distance);
                    priority_queue.push(Node { id: neighbor, distance: new_distance });
                }
            } else {
                distances.insert(neighbor, new_distance);
                priority_queue.push(Node { id: neighbor, distance: new_distance });
            }
        }
    }

    distances
}

fn main() {
    let graph = HashMap::from([
        (0, vec![(1, 4), (2, 2)]),
        (1, vec![(3, 5)]),
        (2, vec![(1, 1), (3, 8)]),
        (3, vec![]),
    ]);

    let distances = dijkstra(&graph, 0);

    for (&node, &distance) in &distances {
        println!("Shortest distance from 0 to {} is {}", node, distance);
    }
}