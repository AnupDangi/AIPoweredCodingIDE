// Function to check if a number is prime
function isPrime(num) {
    if (num <= 1) {
        return false;
    }
    for (let i = 2, sqrt = Math.sqrt(num); i <= sqrt; i++) {
        if (num % i === 0) {
            return false;
        }
    }
    return true;
}

// Get user input
const userInput = prompt("Enter a number to check if it's prime:");

// Check if the input is a valid number
if (!isNaN(userInput)) {
    const number = parseInt(userInput);
    if (isPrime(number)) {
        console.log(`${number} is a prime number.`);
    } else {
        console.log(`${number} is not a prime number.`);
    }
} else {
    console.log("Invalid input. Please enter a number.");
}