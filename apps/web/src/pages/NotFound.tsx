import { Lost } from "../ui/Lost";

export default function NotFound() {
  return (
    <Lost title="Nothing at this address" to="/" action="Back to Mochlos">
      The page you asked for isn't part of Mochlos. The funds, notes, vault and keeper are in the menu.
    </Lost>
  );
}
