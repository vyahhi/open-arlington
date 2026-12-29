"""Small JSON bridge for JavaScript city builds; excludes absent sections and credentials."""
import argparse
from dataclasses import asdict
import json
from cities import add_argument,load

if __name__=='__main__':
    p=add_argument(argparse.ArgumentParser());args=p.parse_args();city=load(args.city)
    print(json.dumps({'name':city.name,'title':city.title,'grid':asdict(city.grid),
        'town':{'town_id':city.town.town_id,'out':city.town.out,'page':city.town.page} if city.town else None,
        'streetscape':asdict(city.streetscape) if city.streetscape else None}))
