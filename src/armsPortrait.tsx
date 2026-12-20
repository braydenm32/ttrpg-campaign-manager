import { Link } from "react-router-dom";
import { ArmsBadge } from "./arms/ArmsPicture";
import type { Borne } from "./arms/bearer";
import type { World } from "./db";
import { pagePath } from "./paths";

/**
 * A page with a coat of arms and no picture (WORLDBUILDING-7): the arms fill the picture box at a
 * size worth having (in place of the small shield by the name), a tap shows them large with the blazon, and the owner still has “Add a picture”
 * under them. Drawn through ArmsBadge, so the drawing code still comes only when a shield is shown.
 */
export function ArmsPortrait({
  borne,
  world,
  worldId,
  name,
  onAdd,
  onChange,
}: {
  borne: Borne;
  world: World | null | undefined;
  worldId: string;
  name: string;
  onAdd?: () => void;
  onChange?: () => void;
}) {
  return (
    <div className="portrait-placeholder arms-portrait">
      <ArmsBadge
        value={borne.arms}
        world={world}
        name={name}
        px={150}
        of={borne.from?.name}
        onChange={onChange}
        note={
          borne.from && (
            <>
              {name} has no arms of their own, so these are the arms of{" "}
              <Link to={pagePath(worldId, borne.from.id)}>
                {borne.from.name}
              </Link>
              .
            </>
          )
        }
      />
      {onAdd && (
        <button type="button" className="link small" onClick={onAdd}>
          Add a picture
        </button>
      )}
    </div>
  );
}
